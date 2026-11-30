import { describe, expect, it } from "vitest";
import type { Layout, TouchButton } from "../layout/types";
import {
  addPage,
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
  renamePage,
  setFont,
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
