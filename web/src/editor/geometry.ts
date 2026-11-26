import { GRID_PADDING, type Size } from "../layout/fit";
import type { Cell, GridSize } from "../layout/types";

// Pointer positions to grid cells, with the same maths as the CSS Grid the canvas draws
// (gridParts.ts, gridTemplate): `padding` around the cells, `gap` between them.

export interface GridPoint {
  col: number;
  row: number;
}

/** A resize handle: which edges it moves (-1 the left/top edge, 1 the right/bottom one, 0 neither). */
export interface Handle {
  dx: -1 | 0 | 1;
  dy: -1 | 0 | 1;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function along(position: number, length: number, count: number, gap: number, padding: number): number {
  const cell = (length - 2 * padding - (count - 1) * gap) / count;
  if (cell <= 0) return 0;
  // Half the gap belongs to each side, so a point in a gap goes to the nearer cell.
  return clamp(Math.floor((position - padding + gap / 2) / (cell + gap)), 0, count - 1);
}

/** The cell under a point (px from the box's top-left corner), clamped into the grid. */
export function cellAt(point: { x: number; y: number }, box: Size, grid: GridSize, padding = GRID_PADDING): GridPoint {
  return {
    col: along(point.x, box.width, grid.columns, grid.gap, padding),
    row: along(point.y, box.height, grid.rows, grid.gap, padding),
  };
}

/** A widget dragged by the cell it was grabbed at (`grab`) to the cell now under the pointer, kept in the grid. */
export function moveCell(start: Cell, grab: GridPoint, now: GridPoint, grid: GridSize): Cell {
  return {
    ...start,
    x: clamp(start.x + now.col - grab.col, 0, Math.max(0, grid.columns - start.w)),
    y: clamp(start.y + now.row - grab.row, 0, Math.max(0, grid.rows - start.h)),
  };
}

/** A widget resized by a handle to the cell now under the pointer: never under one cell, never out of the grid. */
export function resizeCell(start: Cell, handle: Handle, now: GridPoint, grid: GridSize): Cell {
  let { x, y, w, h } = start;
  if (handle.dx === 1) w = clamp(now.col, start.x, grid.columns - 1) - start.x + 1;
  if (handle.dx === -1) {
    x = clamp(now.col, 0, start.x + start.w - 1);
    w = start.x + start.w - x;
  }
  if (handle.dy === 1) h = clamp(now.row, start.y, grid.rows - 1) - start.y + 1;
  if (handle.dy === -1) {
    y = clamp(now.row, 0, start.y + start.h - 1);
    h = start.y + start.h - y;
  }
  return { x, y, w, h };
}

/** A widget nudged with the arrow keys: moved, or resized from its bottom-right corner. */
export function nudgeCell(start: Cell, dx: number, dy: number, resize: boolean, grid: GridSize): Cell {
  if (resize) {
    return {
      ...start,
      w: clamp(start.w + dx, 1, grid.columns - start.x),
      h: clamp(start.h + dy, 1, grid.rows - start.y),
    };
  }
  return {
    ...start,
    x: clamp(start.x + dx, 0, Math.max(0, grid.columns - start.w)),
    y: clamp(start.y + dy, 0, Math.max(0, grid.rows - start.h)),
  };
}

/** The rectangle spanning two cells, either corner first: drawing a group. */
export function rectBetween(a: GridPoint, b: GridPoint): Cell {
  return {
    x: Math.min(a.col, b.col),
    y: Math.min(a.row, b.row),
    w: Math.abs(a.col - b.col) + 1,
    h: Math.abs(a.row - b.row) + 1,
  };
}
