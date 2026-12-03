import { describe, expect, it } from "vitest";
import type { Layout, Widget } from "../layout/types";
import { addGroup, deleteGroup, deleteWidgets, findGroup, firstGroupSpot, groupWidgets, moveSelection, placeGroup, updateGroup } from "./ops";

const w = (id: string, x: number, y: number, ww = 1, h = 1): Widget => ({ id, kind: "touch-button", label: id, position: { x, y, w: ww, h } });

// 6 × 4 grid: a and b side by side at the top left, c far right.
function layout(): Layout {
  return {
    id: "t",
    version: 1,
    name: "T",
    grid: { columns: 6, rows: 4, gap: 8 },
    pages: [{ id: "p1", name: "One", groups: [], widgets: [w("a", 1, 1), w("b", 2, 1), w("c", 5, 0)] }],
  };
}

const page = (l: Layout) => l.pages[0];
const pos = (l: Layout, id: string) => page(l).widgets.find((x) => x.id === id)!.position;

describe("addGroup", () => {
  it("adds a frame with a unique id, never over another group", () => {
    const first = addGroup(layout(), "p1", { x: 0, y: 0, w: 2, h: 2 })!;
    expect(first.id).toBe("group");
    expect(findGroup(first.layout, "group")).toMatchObject({ frame: "line", position: { x: 0, y: 0, w: 2, h: 2 } });
    expect(addGroup(first.layout, "p1", { x: 1, y: 1, w: 2, h: 1 })).toBeNull();
    expect(addGroup(first.layout, "p1", { x: 2, y: 0, w: 1, h: 1 })!.id).toBe("group-2");
    expect(addGroup(layout(), "p1", { x: 5, y: 0, w: 2, h: 1 })).toBeNull();
  });
});

describe("groupWidgets", () => {
  it("fits the frame around the widgets with a cell of padding where there's room", () => {
    const result = groupWidgets(layout(), "p1", ["a", "b"])!;
    expect(findGroup(result.layout, result.id)!.position).toEqual({ x: 0, y: 0, w: 4, h: 3 });
  });

  it("doesn't pad over a widget that wasn't chosen, or over another group", () => {
    const l = layout();
    page(l).widgets.push(w("d", 3, 1));
    page(l).groups.push({ id: "g", frame: "line", position: { x: 0, y: 2, w: 2, h: 1 } });
    const result = groupWidgets(l, "p1", ["a", "b"])!;
    // Right: d would be inside; bottom: group g is in the way.
    expect(findGroup(result.layout, result.id)!.position).toEqual({ x: 0, y: 0, w: 3, h: 2 });
  });

  it("is refused when the widgets' own box overlaps a group", () => {
    const l = layout();
    page(l).groups.push({ id: "g", frame: "line", position: { x: 2, y: 1, w: 1, h: 1 } });
    expect(groupWidgets(l, "p1", ["a", "b"])).toBeNull();
  });
});

describe("placeGroup", () => {
  const grouped = () => groupWidgets(layout(), "p1", ["a", "b"])!.layout; // group at 0,0 4×3

  it("moves the widgets inside along with it", () => {
    const moved = placeGroup(grouped(), "group", { x: 1, y: 1, w: 4, h: 3 });
    expect(findGroup(moved, "group")!.position).toEqual({ x: 1, y: 1, w: 4, h: 3 });
    expect(pos(moved, "a")).toEqual({ x: 2, y: 2, w: 1, h: 1 });
    expect(pos(moved, "b")).toEqual({ x: 3, y: 2, w: 1, h: 1 });
    expect(pos(moved, "c")).toEqual({ x: 5, y: 0, w: 1, h: 1 });
  });

  it("is refused when a widget inside would land on one outside", () => {
    const l = grouped();
    page(l).widgets.push(w("e", 4, 2));
    // dx 2, dy 1: b (2,1) would land on e (4,2).
    expect(placeGroup(l, "group", { x: 2, y: 1, w: 4, h: 3 })).toBe(l);
  });

  it("resizes without moving widgets, never onto another group", () => {
    const l = grouped();
    const resized = placeGroup(l, "group", { x: 1, y: 1, w: 2, h: 1 });
    expect(findGroup(resized, "group")!.position).toEqual({ x: 1, y: 1, w: 2, h: 1 });
    expect(pos(resized, "a")).toEqual(pos(l, "a"));
    const other = addGroup(l, "p1", { x: 4, y: 0, w: 1, h: 1 })!.layout;
    expect(placeGroup(other, "group", { x: 0, y: 0, w: 5, h: 3 })).toBe(other);
  });
});

describe("updateGroup and deleteGroup", () => {
  it("changes fields and ungroups without touching widgets", () => {
    const l = groupWidgets(layout(), "p1", ["a", "b"])!.layout;
    const titled = updateGroup(l, "group", { title: "LANDING", frame: "plate" });
    expect(findGroup(titled, "group")).toMatchObject({ title: "LANDING", frame: "plate" });
    expect(findGroup(updateGroup(titled, "group", { title: undefined }), "group")).not.toHaveProperty("title");
    const ungrouped = deleteGroup(titled, "group");
    expect(page(ungrouped).groups).toHaveLength(0);
    expect(page(ungrouped).widgets).toEqual(page(l).widgets);
  });
});

describe("deleteWidgets", () => {
  it("deletes several, and returns the same layout when none match", () => {
    const l = layout();
    expect(page(deleteWidgets(l, ["a", "c"])).widgets.map((x) => x.id)).toEqual(["b"]);
    expect(deleteWidgets(l, ["zz"])).toBe(l);
  });
});

describe("moveSelection", () => {
  // A group around a and b (columns 0–3, rows 0–2), c alone at the far right.
  const grouped = () => groupWidgets(layout(), "p1", ["a", "b"])!;

  it("moves the chosen widgets, and the chosen groups with their widgets, together", () => {
    const { layout: l, id } = grouped();
    const page2 = { ...page(l), widgets: [...page(l).widgets, w("d", 4, 3)] };
    const start = { ...l, pages: [page2] };
    const moved = moveSelection(start, "p1", ["d"], [id], 1, 0);
    expect(findGroup(moved, id)!.position).toEqual({ x: 1, y: 0, w: 4, h: 3 });
    expect(pos(moved, "a")).toMatchObject({ x: 2, y: 1 });
    expect(pos(moved, "b")).toMatchObject({ x: 3, y: 1 });
    expect(pos(moved, "d")).toMatchObject({ x: 5, y: 3 });
    expect(pos(moved, "c")).toMatchObject({ x: 5, y: 0 });
  });

  it("is refused at the grid's edge, on a widget that stays, or on a group that stays", () => {
    const { layout: l, id } = grouped();
    expect(moveSelection(l, "p1", ["c"], [], 1, 0)).toBe(l);
    expect(moveSelection(l, "p1", ["a"], [], 1, 0)).toBe(l);
    const two = addGroup(l, "p1", { x: 4, y: 3, w: 2, h: 1 })!.layout;
    expect(moveSelection(two, "p1", [], [id], 1, 1)).toBe(two);
    expect(moveSelection(l, "p1", ["a", "b"], [], 0, 0)).toBe(l);
  });

  it("moves widgets next to each other in a row, as one", () => {
    const l = layout();
    const moved = moveSelection(l, "p1", ["a", "b"], [], 1, 0);
    expect(pos(moved, "a")).toMatchObject({ x: 2, y: 1 });
    expect(pos(moved, "b")).toMatchObject({ x: 3, y: 1 });
  });
});

describe("firstGroupSpot", () => {
  it("takes the first spot on no group that cuts through no widget", () => {
    const l = layout();
    page(l).widgets.push(w("wide", 0, 0, 2, 1));
    // Row 0 starting at x 0 holds "wide" whole; x 1 would cut it.
    expect(firstGroupSpot(page(l), l.grid)).toEqual({ x: 0, y: 0, w: 2, h: 2 });
    const taken = addGroup(l, "p1", { x: 0, y: 0, w: 6, h: 3 })!.layout;
    expect(firstGroupSpot(page(taken), taken.grid)).toEqual({ x: 0, y: 3, w: 1, h: 1 });
    const full = addGroup(taken, "p1", { x: 0, y: 3, w: 6, h: 1 })!.layout;
    expect(firstGroupSpot(page(full), full.grid)).toBeNull();
  });
});
