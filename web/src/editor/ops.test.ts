import { describe, expect, it } from "vitest";
import type { Layout } from "../layout/types";
import {
  addPage,
  addWidget,
  changeType,
  deletePage,
  deleteWidget,
  duplicateWidget,
  findWidget,
  firstFree,
  movePage,
  outsideGrid,
  placeWidget,
  renamePage,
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
        widgets: [{ id: "gear", type: "button", position: { x: 0, y: 0, w: 2, h: 1 }, text: "GEAR" }],
      },
    ],
  };
}

describe("addWidget", () => {
  it("puts a widget in the first free spot, with a unique id and defaults", () => {
    const result = addWidget(layout(), "p1", "button")!;
    expect(result.id).toBe("button");
    expect(findWidget(result.layout, "button")).toEqual({ id: "button", type: "button", position: { x: 2, y: 0, w: 1, h: 1 }, text: "BUTTON" });
    const again = addWidget(result.layout, "p1", "button")!;
    expect(again.id).toBe("button-2");
  });

  it("goes where it was dropped, or the nearest free spot", () => {
    expect(findWidget(addWidget(layout(), "p1", "readout", { x: 1, y: 2 })!.layout, "readout")!.position).toEqual({ x: 1, y: 2, w: 2, h: 1 });
    // On top of "gear": moved next to it.
    expect(findWidget(addWidget(layout(), "p1", "button", { x: 1, y: 0 })!.layout, "button")!.position).toEqual({ x: 2, y: 0, w: 1, h: 1 });
  });

  it("shrinks to one cell when the default size doesn't fit, and gives up on a full page", () => {
    const tiny: Layout = { ...layout(), grid: { columns: 3, rows: 1, gap: 8 } };
    expect(findWidget(addWidget(tiny, "p1", "bar")!.layout, "bar")!.position).toEqual({ x: 2, y: 0, w: 1, h: 1 });
    const full = addWidget(tiny, "p1", "button")!.layout;
    expect(addWidget(full, "p1", "button")).toBeNull();
  });

  it("starts display widgets with their options", () => {
    expect(findWidget(addWidget(layout(), "p1", "gauge")!.layout, "gauge")!.display).toEqual({ look: "arc" });
  });
});

describe("placeWidget", () => {
  it("moves and resizes inside the grid", () => {
    const moved = placeWidget(layout(), "gear", { x: 1, y: 2, w: 3, h: 1 });
    expect(findWidget(moved, "gear")!.position).toEqual({ x: 1, y: 2, w: 3, h: 1 });
  });

  it("refuses overlap and the outside of the grid, returning the same layout", () => {
    const l = addWidget(layout(), "p1", "button", { x: 3, y: 0 })!.layout;
    expect(placeWidget(l, "gear", { x: 2, y: 0, w: 2, h: 1 })).toBe(l);
    expect(placeWidget(l, "gear", { x: 3, y: 1, w: 2, h: 1 })).toBe(l);
    expect(placeWidget(l, "gear", { x: -1, y: 0, w: 1, h: 1 })).toBe(l);
    expect(placeWidget(l, "gear", { x: 0, y: 0, w: 2, h: 1 })).toBe(l);
  });
});

describe("widget edits", () => {
  it("patches fields, and removes the ones set to undefined", () => {
    const l = updateWidget(layout(), "gear", { text: undefined, icon: { image: "gear.png" } });
    expect(findWidget(l, "gear")).toEqual({ id: "gear", type: "button", position: { x: 0, y: 0, w: 2, h: 1 }, icon: { image: "gear.png" } });
    expect("text" in findWidget(l, "gear")!).toBe(false);
    expect(withPatch({ a: 1, b: 2 }, { b: undefined })).toEqual({ a: 1 });
  });

  it("keeps the fields when the type changes, but not the display options", () => {
    const bar = addWidget(layout(), "p1", "bar")!;
    const l = updateWidget(bar.layout, bar.id, { binding: { section: "vehicle", path: "x" } });
    const changed = findWidget(changeType(l, bar.id, "readout"), bar.id)!;
    expect(changed.type).toBe("readout");
    expect(changed.binding).toEqual({ section: "vehicle", path: "x" });
    expect(changed.display).toEqual({ label: "VAL", labelPlacement: "left", screen: "lcd" });
    expect("display" in findWidget(changeType(l, bar.id, "button"), bar.id)!).toBe(false);
  });

  it("keeps the look between a button and a toggle, but not into other types", () => {
    const button = addWidget(layout(), "p1", "button")!;
    const l = updateWidget(button.layout, button.id, { display: { look: "plain" } });
    expect(findWidget(changeType(l, button.id, "toggle"), button.id)!.display).toEqual({ look: "plain" });
    expect(findWidget(changeType(l, button.id, "gauge"), button.id)!.display).toEqual({ look: "arc" });
  });

  it("gives a bar or gauge a range when it has a binding without one", () => {
    const readout = addWidget(layout(), "p1", "readout")!;
    const l = updateWidget(readout.layout, readout.id, { binding: { section: "vehicle", path: "x" } });
    expect(findWidget(changeType(l, readout.id, "gauge"), readout.id)!.binding).toEqual({ section: "vehicle", path: "x", range: { min: 0, max: 100 } });
    const ranged = updateWidget(l, readout.id, { binding: { section: "vehicle", path: "x", range: { min: -5, max: 5 } } });
    expect(findWidget(changeType(ranged, readout.id, "bar"), readout.id)!.binding!.range).toEqual({ min: -5, max: 5 });
  });

  it("duplicates next to the original, deeply copied", () => {
    const l = updateWidget(layout(), "gear", { style: { background: "#000" } });
    const result = duplicateWidget(l, "gear")!;
    const copy = findWidget(result.layout, result.id)!;
    expect(result.id).toBe("button");
    expect(copy.position).toEqual({ x: 2, y: 0, w: 2, h: 1 });
    expect(copy.style).toEqual({ background: "#000" });
    expect(copy.style).not.toBe(findWidget(l, "gear")!.style);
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
