import type { Cell, GridSize, Layout, Page } from "../../layout/types";
import { widgetName } from "../../widgets/registry";

export function overlaps(a: Cell, b: Cell): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function insideGrid(cell: Cell, grid: GridSize): boolean {
  return cell.x >= 0 && cell.y >= 0 && cell.w >= 1 && cell.h >= 1 && cell.x + cell.w <= grid.columns && cell.y + cell.h <= grid.rows;
}

/** Whether a widget may go at `cell` on the page: inside the grid and on no other widget. */
export function isFree(page: Page, grid: GridSize, cell: Cell, ignoreId?: string): boolean {
  return insideGrid(cell, grid) && page.widgets.every((w) => w.id === ignoreId || !overlaps(w.position, cell));
}

/** The first free spot for a widget of this size, row by row, or null when there is none. */
export function firstFree(page: Page, grid: GridSize, size: { w: number; h: number }, near?: { x: number; y: number }): Cell | null {
  const candidates: Cell[] = [];
  for (let y = 0; y + size.h <= grid.rows; y++) {
    for (let x = 0; x + size.w <= grid.columns; x++) candidates.push({ x, y, ...size });
  }
  if (near) {
    const distance = (c: Cell) => Math.abs(c.x - near.x) + Math.abs(c.y - near.y);
    candidates.sort((a, b) => distance(a) - distance(b));
  }
  return candidates.find((c) => isFree(page, grid, c)) ?? null;
}

/** What would end up outside a smaller grid: "Page name: widget id" for each widget and group. */
export function outsideGrid(layout: Layout, grid: GridSize): string[] {
  return layout.pages.flatMap((p) => [
    ...p.widgets.filter((w) => !insideGrid(w.position, grid)).map((w) => `${p.name}: ${widgetName(w)}`),
    ...p.groups.filter((g) => !insideGrid(g.position, grid)).map((g) => `${p.name}: group ${g.title?.trim() || g.id}`),
  ]);
}

/** Changes the grid size. Refused when a widget or group wouldn't fit any more (see outsideGrid). */
export function setGrid(layout: Layout, grid: GridSize): Layout {
  const valid = Number.isInteger(grid.columns) && Number.isInteger(grid.rows) && grid.columns >= 1 && grid.rows >= 1 && grid.gap >= 0;
  if (!valid || outsideGrid(layout, grid).length > 0) return layout;
  const g = layout.grid;
  if (g.columns === grid.columns && g.rows === grid.rows && g.gap === grid.gap) return layout;
  return { ...layout, grid: { ...grid } };
}

export function setName(layout: Layout, name: string): Layout {
  return layout.name === name ? layout : { ...layout, name };
}
