import { isKind, upgradeWidget } from "../widgets/registry";
import { isCondition } from "./conditions";
import { normalizeFont } from "./fonts";
import { normalizeTheme } from "./theme";
import { NAMED_VALUE_NAME, RESERVED_NAME } from "./template";
import { LAYOUT_VERSION, type Layout, type NamedValue, type Page, type Widget } from "./types";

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

function positiveInt(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback;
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

/**
 * One widget as it can be used: renamed kinds and older shapes brought up to date, its font,
 * values and hiddenWhen checked. Null (with a warning) when it has no id or an unknown kind, or was made before
 * widget kinds. The position isn't checked here.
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
  const w = upgradeWidget(withCurrentKind(raw as Widget));
  if (typeof w.id !== "string" || !isKind(w.kind)) {
    warnings.push(`${where}: skipped widget "${w.id ?? "?"}" (missing id or unknown kind).`);
    return null;
  }
  const label = `${where}: widget "${w.id}"`;
  let next: Widget = w;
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
  if (next.hiddenWhen !== undefined && !isCondition(next.hiddenWhen)) {
    warnings.push(`${label}: hiddenWhen isn't a condition; ignored.`);
    const { hiddenWhen: _, ...rest } = next;
    next = rest as Widget;
  }
  return next;
}

/**
 * Makes a layout from the server safe to render: hand-written files may leave out arrays or have
 * widgets outside the grid. The server only checks id, name, version and pages
 * (server/src/ScDataTunnel.Core/Layouts/LayoutStore.cs).
 */
export function normalizeLayout(raw: unknown): NormalizedLayout {
  const warnings: string[] = [];
  const input = (raw ?? {}) as Partial<Layout>;
  if (typeof input.version === "number" && input.version > LAYOUT_VERSION) {
    warnings.push(`Made by a newer version of StarMFD (layout version ${input.version}); some parts may not show.`);
  }
  const grid = {
    columns: positiveInt(input.grid?.columns, 8),
    rows: positiveInt(input.grid?.rows, 5),
    gap: typeof input.grid?.gap === "number" && input.grid.gap >= 0 ? input.grid.gap : 8,
  };
  const inGrid = (p: { x: number; y: number; w: number; h: number } | undefined) =>
    p !== undefined && p.x >= 0 && p.y >= 0 && p.w >= 1 && p.h >= 1 && p.x + p.w <= grid.columns && p.y + p.h <= grid.rows;

  let older = 0;
  const pages: Page[] = (Array.isArray(input.pages) ? input.pages : []).map((page, index) => {
    const name = page?.name || `Page ${index + 1}`;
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
      widgets.push(w);
    }
    const groups = (Array.isArray(page?.groups) ? page.groups : []).filter((g) => {
      const ok = typeof g?.id === "string" && inGrid(g.position);
      if (!ok) warnings.push(`${name}: skipped group "${g?.id ?? "?"}" (missing id, or outside the grid).`);
      return ok;
    });
    const showWhen = page?.showWhen !== null && typeof page?.showWhen === "object" ? { showWhen: page.showWhen } : {};
    return { id: page?.id || `page-${index + 1}`, name, ...showWhen, widgets, groups: groups.map((g) => {
      const { font: rawFont, ...rest } = g;
      const font = normalizeFont(rawFont, `${name}: group "${g.id}"`, warnings);
      return { ...rest, frame: g.frame ?? "line", ...(font ? { font } : {}) };
    }) };
  });
  if (pages.length === 0) pages.push({ id: "page-1", name: "Page 1", groups: [], widgets: [] });
  if (older > 0) warnings.push(`Skipped ${older} widget${older === 1 ? "" : "s"} made with an older editor; add ${older === 1 ? "it" : "them"} again.`);
  const theme = normalizeTheme(input.theme, warnings);
  const themeFromVehicle = input.themeFromVehicle === true ? true : undefined;
  const squareCells = input.squareCells === true ? true : undefined;
  const font = normalizeFont(input.font, "Layout", warnings);
  const namedValues = normalizeValues(input.namedValues, "Layout", warnings);

  return {
    // Saved again, it's a current layout (older widgets were left out above).
    layout: { ...input, id: String(input.id ?? ""), version: Math.max(LAYOUT_VERSION, typeof input.version === "number" ? input.version : 0), name: String(input.name ?? "Layout"), grid, pages, theme, themeFromVehicle, squareCells, font, namedValues } as Layout,
    warnings,
  };
}
