import { describe, expect, it } from "vitest";
import { cellAt, moveCell, nudgeCell, rectBetween, resizeCell } from "./geometry";

// 4 × 2 cells of 100 px with 10 px gutters everywhere: 4·100 + 5·10 = 450 wide, 230 high.
const grid = { columns: 4, rows: 2, gap: 10 };
const box = { width: 450, height: 230 };
const gutters = { columns: [10, 10, 10, 10, 10], rows: [10, 10, 10] };

describe("cellAt", () => {
  it("finds the cell under a point, gaps going to the nearer cell", () => {
    expect(cellAt({ x: 15, y: 15 }, box, gutters)).toEqual({ col: 0, row: 0 });
    expect(cellAt({ x: 114, y: 50 }, box, gutters)).toEqual({ col: 0, row: 0 });
    expect(cellAt({ x: 116, y: 50 }, box, gutters)).toEqual({ col: 1, row: 0 });
    expect(cellAt({ x: 340, y: 200 }, box, gutters)).toEqual({ col: 3, row: 1 });
  });

  it("follows wider gutters (around groups)", () => {
    // Cells of 90 px: 10 + 90 + 50 + 90 + 10 + 90 + 10 + 90 + 10 = 450. The second gutter is 50 px wide.
    const wide = { columns: [10, 50, 10, 10, 10], rows: [10, 10, 10] };
    expect(cellAt({ x: 99, y: 5 }, box, wide)).toEqual({ col: 0, row: 0 });
    expect(cellAt({ x: 124, y: 5 }, box, wide)).toEqual({ col: 0, row: 0 });
    expect(cellAt({ x: 126, y: 5 }, box, wide)).toEqual({ col: 1, row: 0 });
    expect(cellAt({ x: 245, y: 5 }, box, wide)).toEqual({ col: 2, row: 0 });
  });

  it("clamps points outside the grid", () => {
    expect(cellAt({ x: -50, y: 999 }, box, gutters)).toEqual({ col: 0, row: 1 });
    expect(cellAt({ x: 9999, y: -1 }, box, gutters)).toEqual({ col: 3, row: 0 });
    expect(cellAt({ x: 5, y: 5 }, { width: 0, height: 0 }, gutters)).toEqual({ col: 0, row: 0 });
  });
});

describe("moveCell", () => {
  it("moves by the cells the pointer moved, inside the grid", () => {
    const start = { x: 1, y: 0, w: 2, h: 1 };
    expect(moveCell(start, { col: 2, row: 0 }, { col: 3, row: 1 }, grid)).toEqual({ x: 2, y: 1, w: 2, h: 1 });
    expect(moveCell(start, { col: 1, row: 0 }, { col: 3, row: 1 }, grid)).toEqual({ x: 2, y: 1, w: 2, h: 1 });
    expect(moveCell(start, { col: 1, row: 0 }, { col: 0, row: 0 }, grid)).toEqual({ x: 0, y: 0, w: 2, h: 1 });
  });
});

describe("resizeCell", () => {
  const start = { x: 1, y: 0, w: 2, h: 1 };

  it("moves the right and bottom edges", () => {
    expect(resizeCell(start, { dx: 1, dy: 1 }, { col: 3, row: 1 }, grid)).toEqual({ x: 1, y: 0, w: 3, h: 2 });
    expect(resizeCell(start, { dx: 1, dy: 0 }, { col: 0, row: 1 }, grid)).toEqual({ x: 1, y: 0, w: 1, h: 1 });
  });

  it("moves the left and top edges, keeping the opposite ones", () => {
    expect(resizeCell(start, { dx: -1, dy: 0 }, { col: 0, row: 0 }, grid)).toEqual({ x: 0, y: 0, w: 3, h: 1 });
    expect(resizeCell(start, { dx: -1, dy: 0 }, { col: 3, row: 0 }, grid)).toEqual({ x: 2, y: 0, w: 1, h: 1 });
    expect(resizeCell({ x: 0, y: 1, w: 1, h: 1 }, { dx: 0, dy: -1 }, { col: 0, row: 0 }, grid)).toEqual({ x: 0, y: 0, w: 1, h: 2 });
  });
});

describe("nudgeCell", () => {
  it("moves or resizes by one cell, inside the grid", () => {
    const start = { x: 2, y: 0, w: 2, h: 1 };
    expect(nudgeCell(start, 1, 0, false, grid)).toEqual(start);
    expect(nudgeCell(start, -1, 1, false, grid)).toEqual({ x: 1, y: 1, w: 2, h: 1 });
    expect(nudgeCell(start, 1, 1, true, grid)).toEqual({ x: 2, y: 0, w: 2, h: 2 });
    expect(nudgeCell(start, -2, 0, true, grid)).toEqual({ x: 2, y: 0, w: 1, h: 1 });
  });
});

describe("rectBetween", () => {
  it("spans two cells in any order", () => {
    expect(rectBetween({ col: 3, row: 2 }, { col: 1, row: 0 })).toEqual({ x: 1, y: 0, w: 3, h: 3 });
    expect(rectBetween({ col: 1, row: 1 }, { col: 1, row: 1 })).toEqual({ x: 1, y: 1, w: 1, h: 1 });
  });
});
