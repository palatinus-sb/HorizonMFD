import { uniqueId } from "../../layout/fit";
import type { Cell, Layout, Page, Widget, WidgetKind } from "../../layout/types";
import type { KindVariant } from "../../widgets/kind";
import { KINDS } from "../../widgets/registry";
import { firstFree, isFree } from "./grid";
import { mapPage, withPatch } from "./shared";

export function allWidgetIds(layout: Layout): string[] {
  return layout.pages.flatMap((p) => p.widgets.map((w) => w.id));
}

/** The page holding a widget. */
export function pageOf(layout: Layout, widgetId: string): Page | undefined {
  return layout.pages.find((p) => p.widgets.some((w) => w.id === widgetId));
}

export function findWidget(layout: Layout, widgetId: string): Widget | undefined {
  return pageOf(layout, widgetId)?.widgets.find((w) => w.id === widgetId);
}

/**
 * Adds a widget of `kind` at `at` (its top-left cell), or in the first free spot of its default
 * size, made from `variant` when given (KindVariant), else the kind's own defaults. Null when it
 * doesn't fit.
 */
export function addWidget(layout: Layout, pageId: string, kind: WidgetKind, at?: { x: number; y: number }, variant?: KindVariant<Widget>): { layout: Layout; id: string } | null {
  const page = layout.pages.find((p) => p.id === pageId);
  if (!page) return null;
  const def = KINDS[kind];
  const size = def.size;
  let position: Cell | null = at ? { ...at, ...size } : firstFree(page, layout.grid, size);
  if (position && !isFree(page, layout.grid, position)) position = at ? firstFree(page, layout.grid, size, at) : null;
  // Nothing of the default size fits: a single cell may still.
  position ??= firstFree(page, layout.grid, { w: 1, h: 1 }, at);
  if (!position) return null;
  const id = uniqueId(kind, allWidgetIds(layout));
  const widget = { id, kind, position, ...(variant ?? def).create() } as Widget;
  return { layout: mapPage(layout, pageId, (p) => ({ ...p, widgets: [...p.widgets, widget] })), id };
}

/** Moves or resizes a widget to `cell`. Refused when the cell is taken or outside the grid. */
export function placeWidget(layout: Layout, widgetId: string, cell: Cell): Layout {
  const page = pageOf(layout, widgetId);
  if (!page || !isFree(page, layout.grid, cell, widgetId)) return layout;
  const current = page.widgets.find((w) => w.id === widgetId)!;
  const p = current.position;
  if (p.x === cell.x && p.y === cell.y && p.w === cell.w && p.h === cell.h) return layout;
  return mapPage(layout, page.id, (pg) => ({
    ...pg,
    widgets: pg.widgets.map((w) => (w.id === widgetId ? { ...w, position: { ...cell } } : w)),
  }));
}

/** Changes a widget's own fields (not its id, kind or position: see placeWidget). */
export function updateWidget(layout: Layout, widgetId: string, patch: object): Layout {
  const page = pageOf(layout, widgetId);
  if (!page) return layout;
  return mapPage(layout, page.id, (pg) => ({
    ...pg,
    widgets: pg.widgets.map((w) => (w.id === widgetId ? withPatch<Widget>(w, patch) : w)),
  }));
}

export function deleteWidget(layout: Layout, widgetId: string): Layout {
  const page = pageOf(layout, widgetId);
  if (!page) return layout;
  return mapPage(layout, page.id, (pg) => ({ ...pg, widgets: pg.widgets.filter((w) => w.id !== widgetId) }));
}

/** A copy of a widget next to it (the nearest free spot of the same size). Null when there's no room. */
export function duplicateWidget(layout: Layout, widgetId: string): { layout: Layout; id: string } | null {
  const page = pageOf(layout, widgetId);
  const widget = page?.widgets.find((w) => w.id === widgetId);
  if (!page || !widget) return null;
  const { w, h, x, y } = widget.position;
  const position = firstFree(page, layout.grid, { w, h }, { x: x + w, y });
  if (!position) return null;
  const id = uniqueId(widget.kind, allWidgetIds(layout));
  const copy: Widget = { ...structuredClone(widget), id, position };
  return { layout: mapPage(layout, page.id, (pg) => ({ ...pg, widgets: [...pg.widgets, copy] })), id };
}

/** Deletes several widgets at once (a multi-selection). */
export function deleteWidgets(layout: Layout, widgetIds: readonly string[]): Layout {
  const ids = new Set(widgetIds);
  let changed = false;
  const pages = layout.pages.map((p) => {
    if (!p.widgets.some((w) => ids.has(w.id))) return p;
    changed = true;
    return { ...p, widgets: p.widgets.filter((w) => !ids.has(w.id)) };
  });
  return changed ? { ...layout, pages } : layout;
}
