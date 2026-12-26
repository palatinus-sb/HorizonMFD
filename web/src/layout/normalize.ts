import { isKind, kindOf, resolveWidget, upgradeWidget, widgetActions, widgetImages, widgetName } from "../widgets/registry";
import { isCondition } from "./conditions";
import { orientationOf, uniqueId } from "./fit";
import { normalizeFont } from "./fonts";
import { dropBroken, fillShape } from "./sanitize";
import { FRAME_BORDER } from "./spacing";
import { normalizeTheme } from "./theme";
import { NAMED_VALUE_NAME, RESERVED_NAME } from "./template";
import { LAYOUT_VERSION, MAX_GRID, type Cell, type Group, type Layout, type LayoutTarget, type NamedValue, type Page, type Widget } from "./types";

export interface NormalizedLayout {
  layout: Layout;
  /** Things the viewer had to fill in or skip, for a hint next to a hand-written layout. */
  warnings: string[];
}

/**
 * Kinds that became part of another: the toggles are buttons with an in-game state now, same
 * fields; the bar is a gauge (its look carries over: segments as lines, else solid).
 */
const RENAMED_KINDS: Record<string, string> = { "touch-toggle": "touch-button", "split-toggle": "split-button", bar: "gauge" };

function withCurrentKind<T>(widget: T): T {
  const w = widget as { kind?: unknown; segments?: unknown; pattern?: unknown } | null;
  const kind = w?.kind;
  if (typeof kind !== "string" || !(kind in RENAMED_KINDS)) return widget;
  const renamed = { ...widget, kind: RENAMED_KINDS[kind] };
  return kind === "bar" && w?.pattern === undefined ? { ...renamed, pattern: w?.segments ? "lines" : "solid" } : renamed;
}

function gridCount(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? Math.min(value, MAX_GRID) : fallback;
}

/** Whether it's a rectangle of whole cells. */
export function isCell(raw: unknown): raw is Cell {
  const p = raw as Partial<Cell> | null | undefined;
  return !!p && [p.x, p.y, p.w, p.h].every((n) => typeof n === "number" && Number.isInteger(n)) && p.w! >= 1 && p.h! >= 1;
}

/** `id`, or the next free `id-2`, `id-3`… when `taken` has it (the editor and pending presses find things by id). */
function freeId(id: string, taken: Set<string>, what: string, warnings: string[]): string {
  const free = uniqueId(id, taken);
  taken.add(free);
  if (free !== id) warnings.push(`${what} "${id}" is there twice; the second is now "${free}".`);
  return free;
}

/** A widget from before widget kinds (layout version 1): a `type` instead of a `kind`. */
function isPreKindWidget(raw: unknown): boolean {
  return !!raw && typeof raw === "object" && !("kind" in raw) && "type" in raw;
}

/**
 * Named values as they can be used: an array of entries with a valid, unique name and a field
 * (hand-written files may have anything). Undefined when none is left.
 */
export function normalizeValues(raw: unknown, where: string, warnings: string[]): NamedValue[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    warnings.push(`${where}: namedValues isn't a list; ignored.`);
    return undefined;
  }
  const seen = new Set<string>();
  const kept = raw.filter((v): v is NamedValue => {
    const ok = !!v && typeof v === "object" && typeof v.name === "string" && NAMED_VALUE_NAME.test(v.name) && v.name !== RESERVED_NAME && !seen.has(v.name)
      && typeof v.section === "string" && typeof v.path === "string";
    if (ok) seen.add(v.name);
    else warnings.push(`${where}: skipped value "${(v as { name?: unknown })?.name ?? "?"}" (bad or repeated name, or no field).`);
    return ok;
  });
  return kept.length > 0 ? kept : undefined;
}

/** Whether everything the viewer and editor work out for it can be, without telemetry. */
function isUsable(widget: Widget): boolean {
  try {
    resolveWidget(widget, { sections: {}, now: 0 });
    widgetName(widget);
    widgetActions(widget);
    widgetImages(widget);
    return true;
  } catch {
    return false;
  }
}

/** In its kind's current shape, or null when it's too far off to tell. */
function upgraded(raw: Widget): Widget | null {
  try {
    return upgradeWidget(withCurrentKind(raw));
  } catch {
    return null;
  }
}

/**
 * One widget as it can be used: renamed kinds and older shapes brought up to date, what its kind
 * needs filled in, its font, values, conditions and key actions checked. Null (with a warning) when it has no
 * id or an unknown kind, was made before widget kinds, or can't be worked out. The position isn't checked here.
 */
export function normalizeWidget(raw: unknown, where: string, warnings: string[]): Widget | null {
  if (!raw || typeof raw !== "object") {
    warnings.push(`${where}: skipped a widget that isn't an object.`);
    return null;
  }
  if (isPreKindWidget(raw)) {
    warnings.push(`${where}: skipped a widget made with an older editor.`);
    return null;
  }
  const w = upgraded(raw as Widget);
  if (!w || typeof w.id !== "string" || !isKind(w.kind)) {
    warnings.push(`${where}: skipped widget "${(raw as { id?: unknown }).id ?? "?"}" (${w ? "missing id or unknown kind" : "not readable"}).`);
    return null;
  }
  const label = `${where}: widget "${w.id}"`;
  let next = fillShape(w, kindOf(w).required ?? {}) as Widget;
  if (next !== w) warnings.push(`${label}: filled in what was missing.`);
  const dropped: string[] = [];
  next = dropBroken(next, dropped);
  for (const path of dropped) warnings.push(`${label}: ${path} isn't a ${path.endsWith("action") ? "key action" : "condition"}; ignored.`);
  if ("font" in next) {
    const font = normalizeFont(next.font, label, warnings);
    const { font: _, ...rest } = next;
    next = (font ? { ...rest, font } : rest) as Widget;
  }
  if ("namedValues" in next) {
    const values = normalizeValues(next.namedValues, label, warnings);
    const { namedValues: _, ...rest } = next;
    next = (values ? { ...rest, namedValues: values } : rest) as Widget;
  }
  if (!isUsable(next)) {
    warnings.push(`${label}: skipped (some of its options have the wrong type).`);
    return null;
  }
  return next;
}

/** One group as it can be used, or null (with a warning) without an id. The position isn't checked here. */
export function normalizeGroup(raw: unknown, where: string, warnings: string[]): Group | null {
  const g = raw as Partial<Group> | null | undefined;
  if (typeof g?.id !== "string") {
    warnings.push(`${where}: skipped a group without an id.`);
    return null;
  }
  const label = `${where}: group "${g.id}"`;
  const { font: rawFont, title, style, disabledWhen, frame, ...rest } = g;
  const font = normalizeFont(rawFont, label, warnings);
  if (disabledWhen !== undefined && !isCondition(disabledWhen)) warnings.push(`${label}: disabledWhen isn't a condition; ignored.`);
  return {
    ...rest,
    ...(typeof title === "string" ? { title } : {}),
    ...(style && typeof style === "object" ? { style } : {}),
    ...(isCondition(disabledWhen) ? { disabledWhen } : {}),
    frame: typeof frame === "string" && Object.hasOwn(FRAME_BORDER, frame) ? frame : "line",
    ...(font ? { font } : {}),
  } as Group;
}

/** The screen a layout was made for, or undefined without a usable size. */
function normalizeTarget(raw: unknown, warnings: string[]): LayoutTarget | undefined {
  if (raw === undefined || raw === null) return undefined;
  const t = raw as Partial<LayoutTarget>;
  const isSize = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
  if (!isSize(t.width) || !isSize(t.height)) {
    warnings.push("Layout: ignored the target (it has no width and height).");
    return undefined;
  }
  const size = { width: t.width, height: t.height };
  const orientation = t.orientation === "portrait" || t.orientation === "landscape" ? t.orientation : orientationOf(size);
  return { ...t, ...size, orientation };
}

/**
 * Makes a layout from the server safe to render: hand-written files may leave out arrays or have
 * widgets outside the grid. The server only checks id, name, version and pages
 * (server/src/ScDataTunnel.Core/Layouts/LayoutStore.cs).
 */
export function normalizeLayout(raw: unknown): NormalizedLayout {
  const warnings: string[] = [];
  const input = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Partial<Layout>;
  if (typeof input.version === "number" && input.version > LAYOUT_VERSION) {
    warnings.push(`Made by a newer version of StarMFD (layout version ${input.version}); some parts may not show.`);
  }
  const grid = {
    columns: gridCount(input.grid?.columns, 8),
    rows: gridCount(input.grid?.rows, 5),
    gap: typeof input.grid?.gap === "number" && input.grid.gap >= 0 ? input.grid.gap : 8,
  };
  const inGrid = (p: unknown) => isCell(p) && p.x >= 0 && p.y >= 0 && p.x + p.w <= grid.columns && p.y + p.h <= grid.rows;
  const ids = { pages: new Set<string>(), widgets: new Set<string>(), groups: new Set<string>() };

  let older = 0;
  const pages: Page[] = (Array.isArray(input.pages) ? input.pages : []).map((page, index) => {
    const name = typeof page?.name === "string" && page.name ? page.name : `Page ${index + 1}`;
    const widgets: Widget[] = [];
    for (const raw of Array.isArray(page?.widgets) ? (page.widgets as unknown[]) : []) {
      // Widgets made before widget kinds (layout version 1) have a `type` instead: they aren't converted.
      if (isPreKindWidget(raw)) {
        older++;
        continue;
      }
      const w = normalizeWidget(raw, name, warnings);
      if (!w) continue;
      if (!inGrid(w.position)) {
        warnings.push(`${name}: skipped widget "${w.id}" (outside the grid).`);
        continue;
      }
      const id = freeId(w.id, ids.widgets, `${name}: widget`, warnings);
      widgets.push(id === w.id ? w : { ...w, id });
    }
    const groups: Group[] = [];
    for (const raw of Array.isArray(page?.groups) ? (page.groups as unknown[]) : []) {
      const g = normalizeGroup(raw, name, warnings);
      if (!g) continue;
      if (!inGrid(g.position)) {
        warnings.push(`${name}: skipped group "${g.id}" (outside the grid).`);
        continue;
      }
      groups.push({ ...g, id: freeId(g.id, ids.groups, `${name}: group`, warnings) });
    }
    if (page?.showWhen !== undefined && !isCondition(page.showWhen)) warnings.push(`${name}: showWhen isn't a condition; ignored.`);
    const showWhen = isCondition(page?.showWhen) ? { showWhen: page.showWhen } : {};
    const id = typeof page?.id === "string" && page.id ? page.id : `page-${index + 1}`;
    return { id: freeId(id, ids.pages, "Page", warnings), name, ...showWhen, widgets, groups };
  });
  if (pages.length === 0) pages.push({ id: "page-1", name: "Page 1", groups: [], widgets: [] });
  if (older > 0) warnings.push(`Skipped ${older} widget${older === 1 ? "" : "s"} made with an older editor; add ${older === 1 ? "it" : "them"} again.`);
  const theme = normalizeTheme(input.theme, warnings);
  const themeFromVehicle = input.themeFromVehicle === true ? true : undefined;
  const squareCells = input.squareCells === true ? true : undefined;
  const font = normalizeFont(input.font, "Layout", warnings);
  const namedValues = normalizeValues(input.namedValues, "Layout", warnings);
  const target = normalizeTarget(input.target, warnings);

  return {
    // Saved again, it's a current layout (older widgets were left out above).
    layout: { ...input, id: String(input.id ?? ""), version: Math.max(LAYOUT_VERSION, typeof input.version === "number" ? input.version : 0), name: String(input.name ?? "Layout"), grid, pages, target, theme, themeFromVehicle, squareCells, font, namedValues } as Layout,
    warnings,
  };
}
