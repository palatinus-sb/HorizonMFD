import { uniqueId } from "../../layout/fit";
import { widgetsInGroup } from "../../layout/groups";
import type { Group, Layout, Page, Widget } from "../../layout/types";
import { isFree, overlaps } from "./grid";
import { allGroupIds, boundingBox, groupFits, shifted } from "./groups";
import { mapPage } from "./shared";
import { allWidgetIds } from "./widgets";

// Copy, paste and moving to another page: a block of widgets and groups that keeps its arrangement.

/** Widgets and groups taken from a page, as copied (positions as they were). */
export interface Clip {
  widgets: Widget[];
  groups: Group[];
}

/** The chosen widgets, and the chosen groups with their widgets, as a copy. */
export function clipOf(page: Page, widgetIds: readonly string[], groupIds: readonly string[]): Clip {
  const groups = page.groups.filter((g) => groupIds.includes(g.id));
  const ids = new Set(widgetIds);
  for (const g of groups) for (const w of widgetsInGroup(g, page.widgets)) ids.add(w.id);
  return { widgets: structuredClone(page.widgets.filter((w) => ids.has(w.id))), groups: structuredClone(groups) };
}

export interface Pasted {
  layout: Layout;
  widgetIds: string[];
  groupIds: string[];
}

/**
 * Puts a clip on a page, its widgets and groups where they were relative to each other: with its
 * top-left at `at`, else where it was, else at the nearest spot where it fits (widgets on free cells,
 * groups on no other group and over no widget of the page). New ids unless `keepIds` (moving).
 * Null when it fits nowhere.
 */
export function pasteClip(layout: Layout, pageId: string, clip: Clip, at?: { x: number; y: number }, keepIds = false): Pasted | null {
  const page = layout.pages.find((p) => p.id === pageId);
  if (!page || (clip.widgets.length === 0 && clip.groups.length === 0)) return null;
  const box = boundingBox([...clip.widgets, ...clip.groups].map((item) => item.position));
  const fits = (x: number, y: number) => {
    const dx = x - box.x;
    const dy = y - box.y;
    return (
      clip.widgets.every((w) => isFree(page, layout.grid, shifted(w.position, dx, dy))) &&
      clip.groups.every((g) => {
        const cell = shifted(g.position, dx, dy);
        return groupFits(page, layout.grid, cell) && page.widgets.every((w) => !overlaps(w.position, cell));
      })
    );
  };
  const origin = at ?? { x: box.x, y: box.y };
  const spots: { x: number; y: number }[] = [];
  if (at) spots.push(at);
  spots.push({ x: box.x, y: box.y });
  const near: { x: number; y: number }[] = [];
  for (let y = 0; y + box.h <= layout.grid.rows; y++) for (let x = 0; x + box.w <= layout.grid.columns; x++) near.push({ x, y });
  near.sort((a, b) => Math.abs(a.x - origin.x) + Math.abs(a.y - origin.y) - (Math.abs(b.x - origin.x) + Math.abs(b.y - origin.y)));
  const spot = [...spots, ...near].find((s) => fits(s.x, s.y));
  if (!spot) return null;

  const dx = spot.x - box.x;
  const dy = spot.y - box.y;
  const takenWidgets = allWidgetIds(layout);
  const takenGroups = allGroupIds(layout);
  const widgets = clip.widgets.map((w) => {
    const id = keepIds && !takenWidgets.includes(w.id) ? w.id : uniqueId(w.kind, takenWidgets);
    takenWidgets.push(id);
    return { ...structuredClone(w), id, position: shifted(w.position, dx, dy) };
  });
  const groups = clip.groups.map((g) => {
    const id = keepIds && !takenGroups.includes(g.id) ? g.id : uniqueId("group", takenGroups);
    takenGroups.push(id);
    return { ...structuredClone(g), id, position: shifted(g.position, dx, dy) };
  });
  return {
    layout: mapPage(layout, pageId, (p) => ({ ...p, widgets: [...p.widgets, ...widgets], groups: [...p.groups, ...groups] })),
    widgetIds: widgets.map((w) => w.id),
    groupIds: groups.map((g) => g.id),
  };
}

/**
 * Moves widgets and groups (with their widgets) to another page, keeping their ids and, where they
 * fit, their cells. One edit. Null when they don't fit on that page.
 */
export function moveToPage(layout: Layout, fromPageId: string, widgetIds: readonly string[], groupIds: readonly string[], toPageId: string): Pasted | null {
  const from = layout.pages.find((p) => p.id === fromPageId);
  if (!from || fromPageId === toPageId || !layout.pages.some((p) => p.id === toPageId)) return null;
  const clip = clipOf(from, widgetIds, groupIds);
  if (clip.widgets.length === 0 && clip.groups.length === 0) return null;
  const moving = new Set(clip.widgets.map((w) => w.id));
  const movingGroups = new Set(clip.groups.map((g) => g.id));
  const without = mapPage(layout, fromPageId, (p) => ({ ...p, widgets: p.widgets.filter((w) => !moving.has(w.id)), groups: p.groups.filter((g) => !movingGroups.has(g.id)) }));
  return pasteClip(without, toPageId, clip, undefined, true);
}
