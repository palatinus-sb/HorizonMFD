import { describe, expect, it } from "vitest";
import type { Layout, TouchButton } from "../layout/types";
import { kindVariants } from "../widgets/registry";
import {
  addPage,
  clipOf,
  moveToPage,
  pasteClip,
  type Clip,
  addWidget,
  deletePage,
  deleteWidget,
  duplicateWidget,
  findWidget,
  firstFree,
  movePage,
  outsideGrid,
  patchState,
  placeWidget,
  renameLayoutValue,
  renamePage,
  renameWidgetValue,
  setLayoutValues,
  setFont,
  setPageShowWhen,
  setGrid,
  updateWidget,
  withPatch,
} from "./ops";

function layout(): Layout {
  return {
    id: "test",
    version: 1,
    name: "Test",
    grid: { columns: 4, rows: 3, gap: 8 },
    pages: [
      {
        id: "p1",
        name: "One",
        groups: [],
        widgets: [{ id: "gear", kind: "touch-button", position: { x: 0, y: 0, w: 2, h: 1 }, label: "GEAR" }],
      },
    ],
  };
}

describe("addWidget", () => {
  it("puts a widget in the first free spot, with a unique id and defaults", () => {
    const result = addWidget(layout(), "p1", "touch-button")!;
    expect(result.id).toBe("touch-button");
    expect(findWidget(result.layout, "touch-button")).toEqual({ id: "touch-button", kind: "touch-button", position: { x: 2, y: 0, w: 1, h: 1 }, label: "BUTTON" });
    const again = addWidget(result.layout, "p1", "touch-button")!;
    expect(again.id).toBe("touch-button-2");
  });

  it("makes the widget from a variant when given one, at the dropped cell", () => {
    const crime = kindVariants("vital").find((v) => v.id === "crime-stat")!;
    const result = addWidget(layout(), "p1", "vital", { x: 3, y: 1 }, crime)!;
    expect(findWidget(result.layout, result.id)).toMatchObject({ kind: "vital", preset: "crime-stat", sublabel: "CRIME", position: { x: 3, y: 1, w: 1, h: 1 } });
    // Without one, the kind's own defaults.
    expect(findWidget(addWidget(layout(), "p1", "vital")!.layout, "vital")).toMatchObject({ preset: "health" });
  });

  it("goes where it was dropped, or the nearest free spot", () => {
    expect(findWidget(addWidget(layout(), "p1", "lcd", { x: 1, y: 2 })!.layout, "lcd")!.position).toEqual({ x: 1, y: 2, w: 2, h: 1 });
    // On top of "gear": moved next to it.
    expect(findWidget(addWidget(layout(), "p1", "touch-button", { x: 1, y: 0 })!.layout, "touch-button")!.position).toEqual({ x: 2, y: 0, w: 1, h: 1 });
  });

  it("shrinks to one cell when the default size doesn't fit, and gives up on a full page", () => {
    const tiny: Layout = { ...layout(), grid: { columns: 3, rows: 1, gap: 8 } };
    expect(findWidget(addWidget(tiny, "p1", "gauge")!.layout, "gauge")!.position).toEqual({ x: 2, y: 0, w: 1, h: 1 });
    const full = addWidget(tiny, "p1", "touch-button")!.layout;
    expect(addWidget(full, "p1", "touch-button")).toBeNull();
  });

  it("starts each kind with its own defaults", () => {
    expect(findWidget(addWidget(layout(), "p1", "gauge")!.layout, "gauge")).toMatchObject({ kind: "gauge", orientation: "horizontal", pattern: "lines" });
    expect(findWidget(addWidget(layout(), "p1", "lcd")!.layout, "lcd")).toMatchObject({ kind: "lcd", lines: ["LINE 1", "LINE 2"] });
  });
});

describe("placeWidget", () => {
  it("moves and resizes inside the grid", () => {
    const moved = placeWidget(layout(), "gear", { x: 1, y: 2, w: 3, h: 1 });
    expect(findWidget(moved, "gear")!.position).toEqual({ x: 1, y: 2, w: 3, h: 1 });
  });

  it("refuses overlap and the outside of the grid, returning the same layout", () => {
    const l = addWidget(layout(), "p1", "touch-button", { x: 3, y: 0 })!.layout;
    expect(placeWidget(l, "gear", { x: 2, y: 0, w: 2, h: 1 })).toBe(l);
    expect(placeWidget(l, "gear", { x: 3, y: 1, w: 2, h: 1 })).toBe(l);
    expect(placeWidget(l, "gear", { x: -1, y: 0, w: 1, h: 1 })).toBe(l);
    expect(placeWidget(l, "gear", { x: 0, y: 0, w: 2, h: 1 })).toBe(l);
  });
});

describe("widget edits", () => {
  it("patches fields, and removes the ones set to undefined", () => {
    const l = updateWidget(layout(), "gear", { sublabel: "UP", icon: { image: "gear.png" } });
    const cleared = updateWidget(l, "gear", { sublabel: undefined });
    expect(findWidget(cleared, "gear")).toEqual({ id: "gear", kind: "touch-button", position: { x: 0, y: 0, w: 2, h: 1 }, label: "GEAR", icon: { image: "gear.png" } });
    expect("sublabel" in findWidget(cleared, "gear")!).toBe(false);
    expect(withPatch({ a: 1, b: 2 }, { b: undefined })).toEqual({ a: 1 });
  });

  it("duplicates next to the original, deeply copied", () => {
    const l = updateWidget(layout(), "gear", { icon: { image: "gear.png" } });
    const result = duplicateWidget(l, "gear")!;
    const copy = findWidget(result.layout, result.id) as TouchButton;
    expect(result.id).toBe("touch-button");
    expect(copy.position).toEqual({ x: 2, y: 0, w: 2, h: 1 });
    expect(copy.icon).toEqual({ image: "gear.png" });
    expect(copy.icon).not.toBe((findWidget(l, "gear") as TouchButton).icon);
  });

  it("deletes", () => {
    expect(findWidget(deleteWidget(layout(), "gear"), "gear")).toBeUndefined();
  });
});

describe("pages", () => {
  it("adds, renames, moves and deletes pages, but never the last", () => {
    const { layout: two, pageId } = addPage(layout());
    expect(pageId).toBe("page-2");
    expect(two.pages.map((p) => p.name)).toEqual(["One", "Page 2"]);
    const renamed = renamePage(two, pageId, "  Combat ");
    expect(renamed.pages[1].name).toBe("Combat");
    expect(renamePage(renamed, pageId, " ")).toBe(renamed);
    const moved = movePage(renamed, pageId, -1);
    expect(moved.pages.map((p) => p.id)).toEqual(["page-2", "p1"]);
    expect(movePage(moved, pageId, -1)).toBe(moved);
    const one = deletePage(moved, "p1");
    expect(one.pages.map((p) => p.id)).toEqual(["page-2"]);
    expect(deletePage(one, "page-2")).toBe(one);
  });

  it("sets and removes the condition that switches to a page", () => {
    const when = { ref: { section: "vehicle", path: "gear" }, op: "truthy" as const };
    const set = setPageShowWhen(layout(), "p1", when);
    expect(set.pages[0].showWhen).toBe(when);
    expect(setPageShowWhen(set, "p1", when)).toBe(set);
    const removed = setPageShowWhen(set, "p1", undefined);
    expect("showWhen" in removed.pages[0]).toBe(false);
  });
});

describe("grid", () => {
  it("grows freely, and refuses to shrink past a widget", () => {
    const l = placeWidget(layout(), "gear", { x: 2, y: 2, w: 2, h: 1 });
    expect(setGrid(l, { columns: 6, rows: 4, gap: 4 }).grid).toEqual({ columns: 6, rows: 4, gap: 4 });
    expect(outsideGrid(l, { columns: 3, rows: 3, gap: 8 })).toEqual(["One: GEAR"]);
    expect(setGrid(l, { columns: 3, rows: 3, gap: 8 })).toBe(l);
    expect(setGrid(l, { columns: 0, rows: 3, gap: 8 })).toBe(l);
  });

  it("finds free spots row by row, or nearest to a cell", () => {
    const page = layout().pages[0];
    expect(firstFree(page, layout().grid, { w: 2, h: 1 })).toEqual({ x: 2, y: 0, w: 2, h: 1 });
    expect(firstFree(page, layout().grid, { w: 1, h: 1 }, { x: 3, y: 2 })).toEqual({ x: 3, y: 2, w: 1, h: 1 });
    expect(firstFree(page, layout().grid, { w: 5, h: 1 })).toBeNull();
  });
});

describe("setFont", () => {
  it("sets the layout's font and drops it when nothing is set", () => {
    const fonted = setFont(layout(), { family: "Arial", size: 120 });
    expect(fonted.font).toEqual({ family: "Arial", size: 120 });
    expect(setFont(fonted, { family: "Arial", size: 120 })).toBe(fonted);
    expect("font" in setFont(fonted, { family: undefined, size: undefined })).toBe(false);
  });
});

describe("patchState", () => {
  const when = { ref: { section: "vehicle", path: "gear" }, op: "truthy" } as const;

  it("sets a look without a condition, and a condition without a look", () => {
    expect(patchState(undefined, { color: "#0f0" })).toEqual({ color: "#0f0" });
    expect(patchState(undefined, { when })).toEqual({ when });
  });

  it("keeps the other half when one changes", () => {
    expect(patchState({ when, color: "#0f0" }, { when: undefined })).toEqual({ color: "#0f0" });
    expect(patchState({ when, color: "#0f0" }, { color: undefined })).toEqual({ when });
  });

  it("is undefined once nothing is left", () => {
    expect(patchState({ when }, { when: undefined })).toBeUndefined();
    expect(patchState(undefined, { label: undefined })).toBeUndefined();
  });
});

describe("named values", () => {
  const qt = { name: "qt", section: "vehicle", path: "qt" };
  function withValues(): Layout {
    const l = layout();
    const widgets = [
      { ...l.pages[0].widgets[0], label: "QT {qt:1}" },
      { id: "own", kind: "touch-button", position: { x: 2, y: 0, w: 1, h: 1 }, label: "{qt}", namedValues: [qt] },
    ] as Layout["pages"][0]["widgets"];
    return { ...l, namedValues: [qt], pages: [{ ...l.pages[0], widgets }] };
  }

  it("rename a layout value where it's used, not where a widget has its own", () => {
    const next = renameLayoutValue(withValues(), "qt", "quantum");
    expect(next.namedValues).toEqual([{ ...qt, name: "quantum" }]);
    expect((findWidget(next, "gear") as TouchButton).label).toBe("QT {quantum:1}");
    expect((findWidget(next, "own") as TouchButton).label).toBe("{qt}");
    expect(renameLayoutValue(withValues(), "nope", "x")).toEqual(withValues());
  });

  it("rename a widget's own value in its own texts only", () => {
    const next = renameWidgetValue(withValues(), "own", "qt", "q");
    const own = findWidget(next, "own") as TouchButton;
    expect(own.label).toBe("{q}");
    expect(own.namedValues).toEqual([{ ...qt, name: "q" }]);
    expect((findWidget(next, "gear") as TouchButton).label).toBe("QT {qt:1}");
  });

  it("set and clear the layout's values", () => {
    const l = layout();
    expect(setLayoutValues(l, undefined)).toBe(l);
    expect(setLayoutValues(l, [qt]).namedValues).toEqual([qt]);
    expect("namedValues" in setLayoutValues(withValues(), [])).toBe(false);
  });
});

describe("copy, paste and moving to a page", () => {
  /** p1: "gear" at 0,0 (2×1), "lamp" at 0,1 inside group "g" (0,1 2×2); p2: empty. */
  function twoPages(): Layout {
    const l = layout();
    const p1 = {
      ...l.pages[0],
      widgets: [...l.pages[0].widgets, { id: "lamp", kind: "edge-lamp", position: { x: 0, y: 1, w: 1, h: 1 }, label: "L" }],
      groups: [{ id: "g", position: { x: 0, y: 1, w: 2, h: 2 }, frame: "line" }],
    } as Layout["pages"][0];
    return { ...l, pages: [p1, { id: "p2", name: "Two", groups: [], widgets: [] }] };
  }

  it("copies groups with their widgets", () => {
    const clip = clipOf(twoPages().pages[0], [], ["g"]);
    expect(clip.groups.map((g) => g.id)).toEqual(["g"]);
    expect(clip.widgets.map((w) => w.id)).toEqual(["lamp"]);
  });

  it("pastes where it was when free, with new ids, else nearby", () => {
    const l = twoPages();
    const onOther = pasteClip(l, "p2", clipOf(l.pages[0], ["gear"], ["g"]))!;
    expect(onOther.widgetIds).toEqual(["touch-button", "edge-lamp"]);
    expect(onOther.groupIds).toEqual(["group"]);
    const p2 = onOther.layout.pages[1];
    expect(p2.widgets.map((w) => w.position)).toEqual([{ x: 0, y: 0, w: 2, h: 1 }, { x: 0, y: 1, w: 1, h: 1 }]);
    expect(p2.groups[0].position).toEqual({ x: 0, y: 1, w: 2, h: 2 });
    // On its own page the spot is taken: the copy goes next to it.
    const same = pasteClip(l, "p1", clipOf(l.pages[0], ["gear"], []))!;
    expect(findWidget(same.layout, same.widgetIds[0])!.position).toEqual({ x: 2, y: 0, w: 2, h: 1 });
    // At a chosen cell.
    const at = pasteClip(l, "p1", clipOf(l.pages[0], ["gear"], []), { x: 2, y: 2 })!;
    expect(findWidget(at.layout, at.widgetIds[0])!.position).toEqual({ x: 2, y: 2, w: 2, h: 1 });
  });

  it("gives up when the block fits nowhere", () => {
    const l = twoPages();
    const big = { widgets: [{ id: "x", kind: "label", position: { x: 0, y: 0, w: 4, h: 3 }, text: "" }], groups: [] } as Clip;
    expect(pasteClip(l, "p1", big)).toBeNull();
  });

  it("moves to another page keeping ids, in one edit", () => {
    const l = twoPages();
    const moved = moveToPage(l, "p1", ["gear"], ["g"], "p2")!;
    expect(moved.widgetIds.sort()).toEqual(["gear", "lamp"]);
    expect(moved.groupIds).toEqual(["g"]);
    expect(moved.layout.pages[0].widgets).toEqual([]);
    expect(moved.layout.pages[0].groups).toEqual([]);
    expect(moved.layout.pages[1].widgets.map((w) => w.id).sort()).toEqual(["gear", "lamp"]);
    expect(moveToPage(l, "p1", ["gear"], [], "p1")).toBeNull();
  });
});
