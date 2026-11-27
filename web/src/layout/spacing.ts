import { GRID_PADDING } from "./fit";
import type { GridSize, Group, GroupFrame } from "./types";

// The space a page's grid leaves between its cells. Without groups every gap is `grid.gap` and the
// outer edges are GRID_PADDING. A group needs room for its frame and title, so the gutters where a
// group edge falls get wider: frames never overlap each other, nor the widgets around them, and
// columns and rows stay shared (widgets line up across the whole page). The viewer and the editor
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

/** The most `style.padding` a group may have, px (as the editor allows). */
export const MAX_PADDING = 40;

/** The height of a group title, px. */
export const TITLE_HEIGHT = 14;

const sides = (n: number): Sides => ({ top: n, right: n, bottom: n, left: n });

/**
 * The room a group takes around its cells: `inset` from the frame line in to its widgets, `outset`
 * from the frame line out (a title on the line sticks out by half its height).
 */
export function groupRoom(group: Pick<Group, "frame" | "title" | "titlePlacement" | "style">): { inset: Sides; outset: Sides } {
  const padding = group.style?.padding;
  const own = typeof padding === "number" && Number.isFinite(padding) ? Math.min(MAX_PADDING, Math.max(0, padding)) : undefined;
  const inset = sides(own ?? FRAME_INSET[group.frame] ?? FRAME_INSET.line);
  const outset = sides(0);
  if (group.title?.trim()) {
    const half = TITLE_HEIGHT / 2;
    switch (group.titlePlacement ?? "top-left") {
      case "inside":
        inset.top += TITLE_HEIGHT;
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
  return {
    columns: columns.map((g, i) => g + colEnd[i] + colStart[i]),
    rows: rows.map((g, i) => g + rowEnd[i] + rowStart[i]),
  };
}
