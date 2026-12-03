import { describe, expect, it } from "vitest";
import { borderWidth, FRAME_INSET, groupRoom, MAX_BORDER, pageGutters, TITLE_HEIGHT, titleHeight } from "./spacing";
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

  it("evens a group's row gaps widened by another group's frame, when asked", () => {
    // Controls spans rows 0–2 in columns 0–3; another group ends under row 0 in columns 5–7.
    const others = [group("b", 5, 0, 3, 1)];
    const uneven = pageGutters(grid, [group("a", 0, 0, 4, 3), ...others]).rows;
    expect(uneven[1]).toBe(8 + 6);
    expect(uneven[2]).toBe(8);
    const { rows } = pageGutters(grid, [group("a", 0, 0, 4, 3, { evenGaps: true }), ...others]);
    expect(rows[1]).toBe(8 + 6);
    expect(rows[2]).toBe(8 + 6);
    // The outer edges and the gutter at the group's own edge are untouched.
    expect(rows[0]).toBe(uneven[0]);
    expect(rows[3]).toBe(uneven[3]);
    expect(rows[4]).toBe(uneven[4]);
  });

  it("evens a group's column gaps too", () => {
    const { columns } = pageGutters(grid, [group("a", 0, 0, 4, 1, { evenGaps: true }), group("b", 0, 2, 2, 1, { frame: "plate" })]);
    expect(columns.slice(1, 4)).toEqual([8 + FRAME_INSET.plate, 8 + FRAME_INSET.plate, 8 + FRAME_INSET.plate]);
  });

  it("evens groups that share gutters until all are even", () => {
    // a (columns 0–3) and c (columns 0–4) share gutters 1–3. b widens gutter 1; a's right edge and
    // d's left edge make gutter 4, inside c, the widest: evening c raises 1–3, which a must keep.
    const groups = [
      group("a", 0, 0, 4, 1, { evenGaps: true }),
      group("b", 0, 1, 1, 1, { frame: "plate" }),
      group("c", 0, 2, 5, 1, { evenGaps: true }),
      group("d", 4, 3, 1, 1, { frame: "plate" }),
    ];
    const { columns } = pageGutters(grid, groups);
    const most = 8 + 6 + FRAME_INSET.plate;
    expect(columns.slice(1, 5)).toEqual([most, most, most, most]);
  });

  it("makes room for a bigger title font", () => {
    expect(titleHeight({})).toBe(TITLE_HEIGHT);
    expect(titleHeight({ font: { size: 200 } })).toBe(TITLE_HEIGHT * 2);
    const big = groupRoom({ frame: "line", title: "BIG", titlePlacement: "inside", font: { size: 150 } });
    expect(big.inset.top).toBe(6 + Math.round(TITLE_HEIGHT * 1.5));
  });

  it("takes a frame's own line width, and keeps the widgets clear of a wide one", () => {
    expect(borderWidth({ frame: "line" })).toBe(1);
    expect(borderWidth({ frame: "hazard" })).toBe(5);
    expect(borderWidth({ frame: "line", style: { borderWidth: 3 } })).toBe(3);
    expect(borderWidth({ frame: "line", style: { borderWidth: 99 } })).toBe(MAX_BORDER);
    expect(borderWidth({ frame: "none", style: { borderWidth: 3 } })).toBe(0);
    expect(groupRoom({ frame: "line", style: { borderWidth: 2 } }).inset.left).toBe(FRAME_INSET.line);
    expect(groupRoom({ frame: "line", style: { borderWidth: 10 } }).inset.left).toBe(14);
    // Padding set by hand wins.
    expect(groupRoom({ frame: "line", style: { borderWidth: 10, padding: 3 } }).inset.left).toBe(3);
  });
});
