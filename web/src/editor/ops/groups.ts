import { uniqueId } from "../../layout/fit";
import { contains, widgetsInGroup } from "../../layout/groups";
import type { Cell, GridSize, Group, Layout, Page } from "../../layout/types";
import { insideGrid, overlaps } from "./grid";
import { mapPage, withPatch } from "./shared";

// Groups: frames behind widgets. Membership is by position (layout/groups.ts),
// groups never overlap each other, and nesting is out of scope.

export function pageOfGroup(layout: Layout, groupId: string): Page | undefined {
  return layout.pages.find((p) => p.groups.some((g) => g.id === groupId));
}

export function findGroup(layout: Layout, groupId: string): Group | undefined {
  return pageOfGroup(layout, groupId)?.groups.find((g) => g.id === groupId);
}

/** Whether a group may go at `cell`: inside the grid and on no other group. */
export function groupFits(page: Page, grid: GridSize, cell: Cell, ignoreId?: string): boolean {
  return insideGrid(cell, grid) && page.groups.every((g) => g.id === ignoreId || !overlaps(g.position, cell));
}

export function allGroupIds(layout: Layout): string[] {
  return layout.pages.flatMap((p) => p.groups.map((g) => g.id));
}

function withGroup(layout: Layout, page: Page, position: Cell): { layout: Layout; id: string } {
  const id = uniqueId("group", allGroupIds(layout));
  const group: Group = { id, position: { ...position }, frame: "line" };
  return { layout: mapPage(layout, page.id, (p) => ({ ...p, groups: [...p.groups, group] })), id };
}

/** A new group drawn over `cell`. Null when it would overlap another group or leave the grid. */
export function addGroup(layout: Layout, pageId: string, cell: Cell): { layout: Layout; id: string } | null {
  const page = layout.pages.find((p) => p.id === pageId);
  if (!page || !groupFits(page, layout.grid, cell)) return null;
  return withGroup(layout, page, cell);
}

/** The cell rectangle around some widgets. */
export function boundingBox(cells: Cell[]): Cell {
  const x = Math.min(...cells.map((c) => c.x));
  const y = Math.min(...cells.map((c) => c.y));
  const right = Math.max(...cells.map((c) => c.x + c.w));
  const bottom = Math.max(...cells.map((c) => c.y + c.h));
  return { x, y, w: right - x, h: bottom - y };
}

/**
 * Where *Group* puts the frame for these widgets: around them, plus a cell on each side where
 * there is room (inside the grid, on no other group, and not taking in a widget that wasn't
 * chosen). Null when even the plain box overlaps a group.
 */
export function groupBoxFor(page: Page, grid: GridSize, widgetIds: readonly string[]): Cell | null {
  const ids = new Set(widgetIds);
  const chosen = page.widgets.filter((w) => ids.has(w.id));
  if (chosen.length === 0) return null;
  let box = boundingBox(chosen.map((w) => w.position));
  if (!groupFits(page, grid, box)) return null;
  const ok = (cell: Cell) =>
    groupFits(page, grid, cell) && widgetsInGroup({ id: "", frame: "none", position: cell }, page.widgets).every((w) => ids.has(w.id));
  const grow: Array<(c: Cell) => Cell> = [
    (c) => ({ ...c, x: c.x - 1, w: c.w + 1 }),
    (c) => ({ ...c, w: c.w + 1 }),
    (c) => ({ ...c, y: c.y - 1, h: c.h + 1 }),
    (c) => ({ ...c, h: c.h + 1 }),
  ];
  for (const g of grow) {
    const next = g(box);
    if (ok(next)) box = next;
  }
  return box;
}

/** Groups the chosen widgets of a page (see groupBoxFor). Null when there's no room for the frame. */
export function groupWidgets(layout: Layout, pageId: string, widgetIds: readonly string[]): { layout: Layout; id: string } | null {
  const page = layout.pages.find((p) => p.id === pageId);
  const box = page ? groupBoxFor(page, layout.grid, widgetIds) : null;
  if (!page || !box) return null;
  return withGroup(layout, page, box);
}

/**
 * Moves or resizes a group to `cell`. Moving (same size) takes its widgets along; refused when one
 * of them would land on a widget outside the group. Resizing never moves widgets. Refused on
 * another group or outside the grid.
 */
export function placeGroup(layout: Layout, groupId: string, cell: Cell): Layout {
  const page = pageOfGroup(layout, groupId);
  const group = page?.groups.find((g) => g.id === groupId);
  if (!page || !group || !groupFits(page, layout.grid, cell, groupId)) return layout;
  const p = group.position;
  if (p.x === cell.x && p.y === cell.y && p.w === cell.w && p.h === cell.h) return layout;

  let widgets = page.widgets;
  if (p.w === cell.w && p.h === cell.h) {
    const dx = cell.x - p.x;
    const dy = cell.y - p.y;
    const members = new Set(widgetsInGroup(group, page.widgets).map((w) => w.id));
    const others = page.widgets.filter((w) => !members.has(w.id));
    widgets = page.widgets.map((w) => (members.has(w.id) ? { ...w, position: { ...w.position, x: w.position.x + dx, y: w.position.y + dy } } : w));
    const blocked = widgets.some((w) => members.has(w.id) && (!insideGrid(w.position, layout.grid) || others.some((o) => overlaps(o.position, w.position))));
    if (blocked) return layout;
  }
  return mapPage(layout, page.id, (pg) => ({
    ...pg,
    widgets,
    groups: pg.groups.map((g) => (g.id === groupId ? { ...g, position: { ...cell } } : g)),
  }));
}

/** The default size of a group added from the palette. */
export const NEW_GROUP_SIZE = { w: 2, h: 2 } as const;

/**
 * Where a group from the palette goes: the first spot, row by row, on no other group and cutting
 * through no widget (each is wholly inside or wholly outside). Falls back to a single cell; null
 * when there is no room at all.
 */
export function firstGroupSpot(page: Page, grid: GridSize, size: { w: number; h: number } = NEW_GROUP_SIZE): Cell | null {
  const clean = (cell: Cell) => groupFits(page, grid, cell) && page.widgets.every((w) => !overlaps(w.position, cell) || contains(cell, w.position));
  for (const s of [size, { w: 1, h: 1 }]) {
    for (let y = 0; y + s.h <= grid.rows; y++) {
      for (let x = 0; x + s.w <= grid.columns; x++) {
        const cell = { x, y, ...s };
        if (clean(cell)) return cell;
      }
    }
  }
  return null;
}

/** The cell rectangle around some widgets and groups of a page (null when none of them is there). */
export function selectionBox(page: Page, widgetIds: readonly string[], groupIds: readonly string[]): Cell | null {
  const cells = [...page.widgets.filter((w) => widgetIds.includes(w.id)), ...page.groups.filter((g) => groupIds.includes(g.id))].map((item) => item.position);
  return cells.length > 0 ? boundingBox(cells) : null;
}

export const shifted = (cell: Cell, dx: number, dy: number): Cell => ({ ...cell, x: cell.x + dx, y: cell.y + dy });

/**
 * Moves a multi-selection by (dx, dy): the chosen widgets, and the chosen groups with their widgets
 * (as placeGroup moves one). Refused when any of them would leave the grid, a moving widget would
 * land on one that stays, or a moving group on one that stays.
 */
export function moveSelection(layout: Layout, pageId: string, widgetIds: readonly string[], groupIds: readonly string[], dx: number, dy: number): Layout {
  const page = layout.pages.find((p) => p.id === pageId);
  if (!page || (dx === 0 && dy === 0)) return layout;
  const groups = new Set(page.groups.filter((g) => groupIds.includes(g.id)).map((g) => g.id));
  const widgets = new Set(page.widgets.filter((w) => widgetIds.includes(w.id)).map((w) => w.id));
  for (const g of page.groups) if (groups.has(g.id)) for (const w of widgetsInGroup(g, page.widgets)) widgets.add(w.id);
  if (groups.size === 0 && widgets.size === 0) return layout;

  const movedWidgets = page.widgets.map((w) => (widgets.has(w.id) ? { ...w, position: shifted(w.position, dx, dy) } : w));
  const movedGroups = page.groups.map((g) => (groups.has(g.id) ? { ...g, position: shifted(g.position, dx, dy) } : g));
  const stayingWidgets = page.widgets.filter((w) => !widgets.has(w.id));
  const stayingGroups = page.groups.filter((g) => !groups.has(g.id));
  const widgetBlocked = movedWidgets.some((w) => widgets.has(w.id) && (!insideGrid(w.position, layout.grid) || stayingWidgets.some((o) => overlaps(o.position, w.position))));
  const groupBlocked = movedGroups.some((g) => groups.has(g.id) && (!insideGrid(g.position, layout.grid) || stayingGroups.some((o) => overlaps(o.position, g.position))));
  if (widgetBlocked || groupBlocked) return layout;
  return mapPage(layout, page.id, (pg) => ({ ...pg, widgets: movedWidgets, groups: movedGroups }));
}

export function updateGroup(layout: Layout, groupId: string, patch: Partial<Omit<Group, "id" | "position">>): Layout {
  const page = pageOfGroup(layout, groupId);
  if (!page) return layout;
  return mapPage(layout, page.id, (pg) => ({ ...pg, groups: pg.groups.map((g) => (g.id === groupId ? withPatch<Group>(g, patch) : g)) }));
}

/** *Ungroup*: removes the frame; its widgets stay where they are. */
export function deleteGroup(layout: Layout, groupId: string): Layout {
  const page = pageOfGroup(layout, groupId);
  if (!page) return layout;
  return mapPage(layout, page.id, (pg) => ({ ...pg, groups: pg.groups.filter((g) => g.id !== groupId) }));
}
