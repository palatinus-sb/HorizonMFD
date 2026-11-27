import { describe, expect, it } from "vitest";
import { FRAME_INSET, groupRoom, pageGutters, TITLE_HEIGHT } from "./spacing";
import type { Group } from "./types";

const grid = { columns: 8, rows: 4, gap: 8 };
const group = (id: string, x: number, y: number, w: number, h: number, extra: Partial<Group> = {}): Group => ({
  id,
  position: { x, y, w, h },
  frame: "line",
  ...extra,
});

describe("groupRoom", () => {
  it("uses the frame's inset, or the group's own padding", () => {
    expect(groupRoom(group("a", 0, 0, 1, 1)).inset).toEqual({ top: 6, right: 6, bottom: 6, left: 6 });
    expect(groupRoom(group("a", 0, 0, 1, 1, { frame: "plate" })).inset.left).toBe(FRAME_INSET.plate);
    expect(groupRoom(group("a", 0, 0, 1, 1, { frame: "plate", style: { padding: 3 } })).inset.left).toBe(3);
    expect(groupRoom(group("a", 0, 0, 1, 1, { style: { padding: 999 } })).inset.left).toBe(40);
  });

  it("makes room for a title on the frame line, above or below, or inside", () => {
    const top = groupRoom(group("a", 0, 0, 1, 1, { title: "FLIGHT" }));
    expect(top.inset.top).toBe(Math.max(6, TITLE_HEIGHT / 2));
    expect(top.outset).toEqual({ top: TITLE_HEIGHT / 2, right: 0, bottom: 0, left: 0 });

    const bottom = groupRoom(group("a", 0, 0, 1, 1, { title: "FLIGHT", titlePlacement: "bottom-left" }));
    expect(bottom.outset.bottom).toBe(TITLE_HEIGHT / 2);
    expect(bottom.outset.top).toBe(0);

    const inside = groupRoom(group("a", 0, 0, 1, 1, { title: "FLIGHT", titlePlacement: "inside" }));
    expect(inside.inset.top).toBe(6 + TITLE_HEIGHT);
    expect(inside.outset.top).toBe(0);

    expect(groupRoom(group("a", 0, 0, 1, 1, { title: "  " })).outset.top).toBe(0);
  });
});

describe("pageGutters", () => {
  it("is the plain gap and padding without groups", () => {
    expect(pageGutters(grid, [])).toEqual({ columns: [12, 8, 8, 8, 8, 8, 8, 8, 12], rows: [12, 8, 8, 8, 12] });
  });

  it("widens the gutter between two groups side by side, so their frames are a gap apart", () => {
    const { columns, rows } = pageGutters(grid, [group("a", 0, 1, 4, 2), group("b", 4, 1, 4, 2)]);
    expect(columns).toEqual([12 + 6, 8, 8, 8, 8 + 6 + 6, 8, 8, 8, 12 + 6]);
    // Frame a's right edge and frame b's left edge are each 6 px into the gutter: 8 px stay between them.
    expect(columns[4] - 6 - 6).toBe(grid.gap);
    expect(rows).toEqual([12, 8 + 6, 8, 8 + 6, 12]);
  });

  it("keeps the larger room when two groups end at the same boundary", () => {
    const { columns } = pageGutters(grid, [group("a", 0, 0, 2, 1), group("b", 0, 2, 2, 1, { frame: "plate" })]);
    expect(columns[2]).toBe(8 + FRAME_INSET.plate);
    expect(columns[0]).toBe(12 + FRAME_INSET.plate);
  });

  it("leaves room for titles above the frame", () => {
    const { rows } = pageGutters(grid, [group("a", 0, 1, 2, 1, { title: "FLIGHT" })]);
    expect(rows[1]).toBe(8 + TITLE_HEIGHT / 2 + Math.max(6, TITLE_HEIGHT / 2));
    expect(rows[2]).toBe(8 + 6);
  });
});
