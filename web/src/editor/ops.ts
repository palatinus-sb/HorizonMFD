import { uniqueId } from "../layout/fit";
import { widgetsInGroup } from "../layout/groups";
import type { ThemePreset } from "../layout/presets";
import { DEFAULT_THEME, THEME_KEY, THEME_ROLES, customColors, fullTheme, isRole, mapLayoutStrings, themeRef } from "../layout/theme";
import { INTERACTIVE_TYPES, type Cell, type DataBinding, type GridSize, type Group, type Layout, type Page, type Widget, type WidgetType } from "../layout/types";

// Edits to a layout, as pure functions: each returns a new layout and never changes its input. An
// edit that isn't possible (a cell taken, outside the grid, the last page) returns the same object,
// so callers can tell with `===`.

/** The size a new widget starts with, in cells. */
export const DEFAULT_SIZES: Record<WidgetType, { w: number; h: number }> = {
  button: { w: 1, h: 1 },
  toggle: { w: 1, h: 1 },
  indicator: { w: 1, h: 1 },
  bar: { w: 3, h: 1 },
  gauge: { w: 2, h: 2 },
  readout: { w: 2, h: 1 },
  label: { w: 2, h: 1 },
};

/** What a new widget of each type starts with, besides its id and position. */
function defaultsFor(type: WidgetType): Partial<Widget> {
  switch (type) {
    case "button":
      return { text: "BUTTON" };
    case "toggle":
      return { text: "TOGGLE" };
    case "indicator":
      return { text: "LAMP" };
    case "label":
      return { text: "LABEL" };
    default:
      return displayDefaults(type) ? { display: displayDefaults(type) } : {};
  }
}

/** The display options a bar, gauge or readout starts with. */
export function displayDefaults(type: WidgetType): Widget["display"] {
  switch (type) {
    case "bar":
      return { orientation: "horizontal", look: "continuous" };
    case "gauge":
      return { look: "arc" };
    case "readout":
      return { label: "VAL", labelPlacement: "left", screen: "lcd" };
    default:
      return undefined;
  }
}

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

function allWidgetIds(layout: Layout): string[] {
  return layout.pages.flatMap((p) => p.widgets.map((w) => w.id));
}

function mapPage(layout: Layout, pageId: string, fn: (page: Page) => Page): Layout {
  let changed = false;
  const pages = layout.pages.map((p) => {
    if (p.id !== pageId) return p;
    const next = fn(p);
    if (next !== p) changed = true;
    return next;
  });
  return changed ? { ...layout, pages } : layout;
}

/** The page holding a widget. */
export function pageOf(layout: Layout, widgetId: string): Page | undefined {
  return layout.pages.find((p) => p.widgets.some((w) => w.id === widgetId));
}

export function findWidget(layout: Layout, widgetId: string): Widget | undefined {
  return pageOf(layout, widgetId)?.widgets.find((w) => w.id === widgetId);
}

/**
 * Adds a widget of `type` at `at` (its top-left cell), or in the first free spot of its default
 * size. Null when it doesn't fit.
 */
export function addWidget(layout: Layout, pageId: string, type: WidgetType, at?: { x: number; y: number }): { layout: Layout; id: string } | null {
  const page = layout.pages.find((p) => p.id === pageId);
  if (!page) return null;
  const size = DEFAULT_SIZES[type];
  let position: Cell | null = at ? { ...at, ...size } : firstFree(page, layout.grid, size);
  if (position && !isFree(page, layout.grid, position)) position = at ? firstFree(page, layout.grid, size, at) : null;
  // Nothing of the default size fits: a single cell may still.
  position ??= firstFree(page, layout.grid, { w: 1, h: 1 }, at);
  if (!position) return null;
  const id = uniqueId(type, allWidgetIds(layout));
  const widget: Widget = { id, type, position, ...defaultsFor(type) };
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

/** Copies `patch` over `target`; keys set to undefined are removed, so the saved JSON stays clean. */
export function withPatch<T extends object>(target: T, patch: Partial<T>): T {
  const next = { ...target } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  return next as T;
}

/** Changes a widget's fields (not its id or position: see placeWidget). */
export function updateWidget(layout: Layout, widgetId: string, patch: Partial<Omit<Widget, "id" | "position">>): Layout {
  const page = pageOf(layout, widgetId);
  if (!page) return layout;
  return mapPage(layout, page.id, (pg) => ({
    ...pg,
    widgets: pg.widgets.map((w) => (w.id === widgetId ? withPatch<Widget>(w, patch) : w)),
  }));
}

/** The range a bar or gauge starts with, so it shows a fill straight away. */
export const DEFAULT_RANGE = { min: 0, max: 100 } as const;

/** Bars and gauges need a range: a binding without one gets the default. */
export function withDefaultRange(type: WidgetType, binding: DataBinding | undefined): DataBinding | undefined {
  if (!binding || binding.range || (type !== "bar" && type !== "gauge")) return binding;
  return { ...binding, range: { ...DEFAULT_RANGE } };
}

/**
 * Changes a widget's type. Text, binding, states, action and style stay (they may matter again
 * after switching back); the display options are per type, so they start over, except between a
 * button and a toggle, which share theirs (the look).
 */
export function changeType(layout: Layout, widgetId: string, type: WidgetType): Layout {
  const widget = findWidget(layout, widgetId);
  if (!widget || widget.type === type) return layout;
  const shared = INTERACTIVE_TYPES.includes(widget.type) && INTERACTIVE_TYPES.includes(type);
  return updateWidget(layout, widgetId, { type, display: shared ? widget.display : displayDefaults(type), binding: withDefaultRange(type, widget.binding) });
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
  const id = uniqueId(widget.type, allWidgetIds(layout));
  const copy: Widget = { ...structuredClone(widget), id, position };
  return { layout: mapPage(layout, page.id, (pg) => ({ ...pg, widgets: [...pg.widgets, copy] })), id };
}

export function addPage(layout: Layout, name?: string): { layout: Layout; pageId: string } {
  const ids = layout.pages.map((p) => p.id);
  const pageId = uniqueId(`page-${layout.pages.length + 1}`, ids);
  const page: Page = { id: pageId, name: name?.trim() || `Page ${layout.pages.length + 1}`, groups: [], widgets: [] };
  return { layout: { ...layout, pages: [...layout.pages, page] }, pageId };
}

export function renamePage(layout: Layout, pageId: string, name: string): Layout {
  const trimmed = name.trim();
  if (!trimmed) return layout;
  return mapPage(layout, pageId, (p) => (p.name === trimmed ? p : { ...p, name: trimmed }));
}

/** Moves a page one place left (-1) or right (1). */
export function movePage(layout: Layout, pageId: string, direction: -1 | 1): Layout {
  const index = layout.pages.findIndex((p) => p.id === pageId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= layout.pages.length) return layout;
  const pages = [...layout.pages];
  [pages[index], pages[target]] = [pages[target], pages[index]];
  return { ...layout, pages };
}

/** Deletes a page and its widgets. Never the last one: a layout always has a page. */
export function deletePage(layout: Layout, pageId: string): Layout {
  if (layout.pages.length <= 1 || !layout.pages.some((p) => p.id === pageId)) return layout;
  return { ...layout, pages: layout.pages.filter((p) => p.id !== pageId) };
}

/** What would end up outside a smaller grid: "Page name: widget id" for each widget and group. */
export function outsideGrid(layout: Layout, grid: GridSize): string[] {
  return layout.pages.flatMap((p) => [
    ...p.widgets.filter((w) => !insideGrid(w.position, grid)).map((w) => `${p.name}: ${w.text?.trim() || w.id}`),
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

// Groups (docs/PLAN.md 2.5.5): frames behind widgets. Membership is by position (layout/groups.ts),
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

function allGroupIds(layout: Layout): string[] {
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
function boundingBox(cells: Cell[]): Cell {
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

// The theme (layout/theme.ts). Roles fall back to the defaults when cleared; named colors are the
// layout's own, and widgets refer to them by name.

function withTheme(layout: Layout, theme: Record<string, string>): Layout {
  const next = { ...layout };
  if (Object.keys(theme).length > 0) next.theme = theme;
  else delete next.theme;
  return next;
}

/** Sets a theme color, or clears it (`undefined`: a role goes back to its default). */
export function setThemeColor(layout: Layout, key: string, color: string | undefined): Layout {
  if (!THEME_KEY.test(key) || layout.theme?.[key] === color) return layout;
  const theme = { ...layout.theme };
  if (color === undefined) delete theme[key];
  else theme[key] = color;
  return withTheme(layout, theme);
}

/** A preset's role colors (only those that differ from the defaults); the named colors stay. */
export function applyPreset(layout: Layout, preset: ThemePreset): Layout {
  const theme: Record<string, string> = Object.fromEntries(customColors(layout.theme));
  for (const role of THEME_ROLES) if (preset.roles[role] !== DEFAULT_THEME[role]) theme[role] = preset.roles[role];
  const same = JSON.stringify(theme) === JSON.stringify(layout.theme ?? {});
  return same ? layout : withTheme(layout, theme);
}

/** Whether the layout draws with the theme of the ship the player sits in. */
export function setThemeFromVehicle(layout: Layout, on: boolean): Layout {
  if ((layout.themeFromVehicle ?? false) === on) return layout;
  const { themeFromVehicle: _, ...rest } = layout;
  return on ? { ...rest, themeFromVehicle: true } : rest;
}

/** A name for a new named color: color, color-2, … */
export function newThemeColorName(layout: Layout): string {
  return uniqueId("color", Object.keys(fullTheme(layout.theme)));
}

/** Renames a named color and the widget colors that refer to it. Not possible for roles or taken names. */
export function renameThemeColor(layout: Layout, from: string, to: string): Layout {
  const theme = layout.theme ?? {};
  if (from === to || isRole(from) || isRole(to) || !(from in theme) || to in theme || !THEME_KEY.test(to)) return layout;
  // Keep the order: the renamed color stays where it was.
  const renamed = Object.fromEntries(Object.entries(theme).map(([k, v]) => [k === from ? to : k, v]));
  const oldRef = themeRef(from);
  const newRef = themeRef(to);
  return mapLayoutStrings(withTheme(layout, renamed), (s) => (s === oldRef ? newRef : s));
}

/** Removes a named color; widget colors that referred to it get its color, so none goes missing. */
export function removeThemeColor(layout: Layout, key: string): Layout {
  const theme = layout.theme ?? {};
  if (isRole(key) || !(key in theme)) return layout;
  const color = theme[key];
  const rest = { ...theme };
  delete rest[key];
  const ref = themeRef(key);
  return mapLayoutStrings(withTheme(layout, rest), (s) => (s === ref ? color : s));
}

/** How many widget and group colors refer to a theme color. */
export function themeColorUses(layout: Layout, key: string): number {
  const ref = themeRef(key);
  let uses = 0;
  mapLayoutStrings(layout, (s) => {
    if (s === ref) uses++;
    return s;
  });
  return uses;
}
