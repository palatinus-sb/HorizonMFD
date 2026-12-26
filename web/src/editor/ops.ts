import { uniqueId } from "../layout/fit";
import { contains, widgetsInGroup } from "../layout/groups";
import type { ThemePreset } from "../layout/presets";
import { DEFAULT_THEME, THEME_KEY, THEME_ROLES, customColors, fullTheme, isRole, mapLayoutStrings, themeRef } from "../layout/theme";
import { cleanFont } from "../layout/fonts";
import { renamePlaceholders } from "../layout/template";
import type { Cell, Condition, GridSize, Group, Layout, NamedValue, Page, TextFont, ToggleState, Widget, WidgetKind } from "../layout/types";
import type { KindVariant } from "../widgets/kind";
import { KINDS, widgetName } from "../widgets/registry";

// Edits to a layout, as pure functions: each returns a new layout and never changes its input. An
// edit that isn't possible (a cell taken, outside the grid, the last page) returns the same object,
// so callers can tell with `===`.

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

/** Copies `patch` over `target`; keys set to undefined are removed, so the saved JSON stays clean. */
export function withPatch<T extends object>(target: T, patch: Partial<T>): T {
  const next = { ...target } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  return next as T;
}

/**
 * A button state (active, processing) with a change: its condition (Data tab) and its look (Look
 * tab) are set apart, so either may be set alone. Undefined once nothing is left.
 */
export function patchState(state: ToggleState | undefined, patch: Partial<ToggleState>): ToggleState | undefined {
  const next = withPatch(state ?? {}, patch);
  return Object.keys(next).length > 0 ? next : undefined;
}

/** Changes a widget's own fields (not its id, kind or position: see placeWidget). */
export function updateWidget(layout: Layout, widgetId: string, patch: object): Layout {
  const page = pageOf(layout, widgetId);
  if (!page) return layout;
  return mapPage(layout, page.id, (pg) => ({
    ...pg,
    widgets: pg.widgets.map((w) => (w.id === widgetId ? (withPatch(w, patch as Partial<Widget>) as Widget) : w)),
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

/** Sets (or, with undefined, removes) the condition that switches the viewer to a page. */
export function setPageShowWhen(layout: Layout, pageId: string, showWhen: Condition | undefined): Layout {
  return mapPage(layout, pageId, (p) => (p.showWhen === showWhen ? p : withPatch(p, { showWhen })));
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

const shifted = (cell: Cell, dx: number, dy: number): Cell => ({ ...cell, x: cell.x + dx, y: cell.y + dy });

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

/** Whether widgets keep square cells instead of stretching with the screen (Layout.squareCells). */
export function setSquareCells(layout: Layout, on: boolean): Layout {
  if ((layout.squareCells ?? false) === on) return layout;
  const { squareCells: _, ...rest } = layout;
  return on ? { ...rest, squareCells: true } : rest;
}

/** The layout's text font (Layout.font); dropped when nothing is set. */
export function setFont(layout: Layout, font: TextFont | undefined): Layout {
  const next = cleanFont(font);
  if (JSON.stringify(next) === JSON.stringify(layout.font)) return layout;
  const { font: _, ...rest } = layout;
  return next ? { ...rest, font: next } : rest;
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

// Named values (template.ts): `{name}` in a widget's texts. A layout's are shared by every widget; a
// widget's own value of the same name wins.

/** Every string inside `value`, mapped; the same object when none changed. */
function mapStrings<T>(value: T, map: (s: string) => string): T {
  let changed = false;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      const next = map(v);
      if (next !== v) changed = true;
      return next;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  const next = walk(value) as T;
  return changed ? next : value;
}

const ownValues = (widget: Widget): NamedValue[] | undefined => ("namedValues" in widget ? widget.namedValues : undefined);

/** The values with the one called `from` renamed to `to`. */
function withRenamedValue(values: NamedValue[] | undefined, from: string, to: string): NamedValue[] | undefined {
  return values?.map((v) => (v.name === from ? { ...v, name: to } : v));
}

/** The layout's named values (none: removed). */
export function setLayoutValues(layout: Layout, values: NamedValue[] | undefined): Layout {
  if (JSON.stringify(values ?? []) === JSON.stringify(layout.namedValues ?? [])) return layout;
  const { namedValues: _, ...rest } = layout;
  return values && values.length > 0 ? { ...rest, namedValues: values } : rest;
}

/** Renames a widget's own value, and its `{from}` placeholders in that widget's texts. */
export function renameWidgetValue(layout: Layout, widgetId: string, from: string, to: string): Layout {
  const page = pageOf(layout, widgetId);
  if (!page || from === to) return layout;
  return mapPage(layout, page.id, (pg) => ({
    ...pg,
    widgets: pg.widgets.map((w) => {
      if (w.id !== widgetId || !ownValues(w)?.some((v) => v.name === from)) return w;
      const { namedValues, ...rest } = w as Widget & { namedValues?: NamedValue[] };
      return { ...mapStrings(rest, (s) => renamePlaceholders(s, from, to)), namedValues: withRenamedValue(namedValues, from, to) } as Widget;
    }),
  }));
}

/**
 * Renames a layout value, and its `{from}` placeholders in every widget that uses it (not those with
 * a value of their own by that name, which shows theirs).
 */
export function renameLayoutValue(layout: Layout, from: string, to: string): Layout {
  if (from === to || !layout.namedValues?.some((v) => v.name === from)) return layout;
  const pages = layout.pages.map((p) => {
    const widgets = p.widgets.map((w) => {
      if (ownValues(w)?.some((v) => v.name === from)) return w;
      const { namedValues, ...rest } = w as Widget & { namedValues?: NamedValue[] };
      const renamed = mapStrings(rest, (s) => renamePlaceholders(s, from, to));
      return renamed === rest ? w : ({ ...renamed, ...(namedValues ? { namedValues } : {}) } as Widget);
    });
    return widgets.every((w, i) => w === p.widgets[i]) ? p : { ...p, widgets };
  });
  return { ...layout, pages, namedValues: withRenamedValue(layout.namedValues, from, to) };
}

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
    return { ...structuredClone(w), id, position: shifted(w.position, dx, dy) } as Widget;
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
