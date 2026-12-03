import { GRID_PADDING } from "./fit";
import type { GridSize, Group, GroupFrame } from "./types";

// The space a page's grid leaves between its cells. Without groups every gap is `grid.gap` and the
// outer edges are GRID_PADDING. A group needs room for its frame and title, so the gutters where a
// group edge falls get wider: frames never overlap each other, nor the widgets around them, and
// columns and rows stay shared (widgets line up across the whole page). Since they are shared, a
// gutter widened for one group's frame widens it inside other groups too; a group with `evenGaps`
// gets its other inner gutters widened to match. The viewer and the editor
// draw with these gutters (viewer/gridParts.tsx) and the editor hit-tests with them (editor/geometry.ts).

export interface Sides {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** The gutter widths in px: `count + 1` per axis, the first and last being the outer edges. */
export interface Gutters {
  columns: number[];
  rows: number[];
}

/** px between a frame and its widgets: room for each frame's look (corners, screws, stripes). */
export const FRAME_INSET: Record<GroupFrame, number> = {
  none: 6,
  line: 6,
  brackets: 8,
  chamfer: 10,
  hazard: 10,
  plate: 12,
};

/** Each frame style's own line width, px: the outline, the corner ticks, the hazard stripes' band. None has no line. */
export const FRAME_BORDER: Record<GroupFrame, number> = {
  none: 0,
  line: 1,
  brackets: 2,
  chamfer: 1,
  hazard: 5,
  plate: 1,
};

/** The widest `style.borderWidth`, px (as the editor allows). */
export const MAX_BORDER = 12;

/** px kept between a frame's line and its widgets when the line is wider than the frame style's own. */
const BORDER_ROOM = 4;

/** A group's line width, px: its own (within 0–MAX_BORDER) or its frame style's. */
export function borderWidth(group: Pick<Group, "frame" | "style">): number {
  if (group.frame === "none") return 0;
  const own = group.style?.borderWidth;
  return typeof own === "number" && Number.isFinite(own) ? Math.min(MAX_BORDER, Math.max(0, own)) : (FRAME_BORDER[group.frame] ?? FRAME_BORDER.line);
}

/** The most `style.padding` a group may have, px (as the editor allows). */
export const MAX_PADDING = 40;

/** The height of a group title at its default size, px. */
export const TITLE_HEIGHT = 14;

/** The height of a group's title, px: grows with the title's font size. */
export function titleHeight(group: Pick<Group, "font">): number {
  const size = group.font?.size;
  return size === undefined ? TITLE_HEIGHT : Math.round((TITLE_HEIGHT * size) / 100);
}

const sides = (n: number): Sides => ({ top: n, right: n, bottom: n, left: n });

/**
 * The room a group takes around its cells: `inset` from the frame line in to its widgets, `outset`
 * from the frame line out (a title on the line sticks out by half its height).
 */
export function groupRoom(group: Pick<Group, "frame" | "title" | "titlePlacement" | "style" | "font">): { inset: Sides; outset: Sides } {
  const padding = group.style?.padding;
  const own = typeof padding === "number" && Number.isFinite(padding) ? Math.min(MAX_PADDING, Math.max(0, padding)) : undefined;
  // A wider line than the style's own pushes the widgets in, so it never covers them.
  const base = FRAME_INSET[group.frame] ?? FRAME_INSET.line;
  const inset = sides(own ?? Math.max(base, borderWidth(group) + BORDER_ROOM));
  const outset = sides(0);
  if (group.title?.trim()) {
    const height = titleHeight(group);
    const half = height / 2;
    switch (group.titlePlacement ?? "top-left") {
      case "inside":
        inset.top += height;
        break;
      case "bottom-left":
        inset.bottom = Math.max(inset.bottom, half);
        outset.bottom = half;
        break;
      default:
        inset.top = Math.max(inset.top, half);
        outset.top = half;
    }
  }
  return { inset, outset };
}

/** The gutters of a page's grid (see the top of this file). */
export function pageGutters(grid: GridSize, groups: readonly Group[]): Gutters {
  const base = (count: number) => Array.from({ length: count + 1 }, (_, i) => (i === 0 || i === count ? GRID_PADDING : grid.gap));
  const columns = base(grid.columns);
  const rows = base(grid.rows);
  // Per boundary, the most room any group ending there needs, and any group starting there.
  const colEnd = new Array<number>(grid.columns + 1).fill(0);
  const colStart = new Array<number>(grid.columns + 1).fill(0);
  const rowEnd = new Array<number>(grid.rows + 1).fill(0);
  const rowStart = new Array<number>(grid.rows + 1).fill(0);
  const put = (list: number[], index: number, value: number) => {
    if (index >= 0 && index < list.length) list[index] = Math.max(list[index], value);
  };
  for (const g of groups) {
    const { inset, outset } = groupRoom(g);
    const { x, y, w, h } = g.position;
    put(colStart, x, inset.left + outset.left);
    put(colEnd, x + w, inset.right + outset.right);
    put(rowStart, y, inset.top + outset.top);
    put(rowEnd, y + h, inset.bottom + outset.bottom);
  }
  const gutters = {
    columns: columns.map((g, i) => g + colEnd[i] + colStart[i]),
    rows: rows.map((g, i) => g + rowEnd[i] + rowStart[i]),
  };
  evenOut(gutters, groups);
  return gutters;
}

/** Raises `list[from … to]` (inclusive) to their max; whether anything changed. */
function raiseToMax(list: number[], from: number, to: number): boolean {
  const inner = list.slice(Math.max(0, from), Math.min(list.length, to + 1));
  if (inner.length < 2) return false;
  const most = Math.max(...inner);
  let changed = false;
  for (let i = Math.max(0, from); i <= Math.min(list.length - 1, to); i++) {
    if (list[i] < most) {
      list[i] = most;
      changed = true;
    }
  }
  return changed;
}

/**
 * Evens out the inner gutters of groups with `evenGaps`. Rows and columns are page-wide, so evening
 * one group can leave another sharing them uneven: repeat until none changes (gutters only grow, to the
 * widest there is, so this ends).
 */
function evenOut(gutters: Gutters, groups: readonly Group[]): void {
  const even = groups.filter((g) => g.evenGaps);
  for (let changed = even.length > 0; changed; ) {
    changed = false;
    for (const { position: p } of even) {
      changed = raiseToMax(gutters.columns, p.x + 1, p.x + p.w - 1) || changed;
      changed = raiseToMax(gutters.rows, p.y + 1, p.y + p.h - 1) || changed;
    }
  }
}
