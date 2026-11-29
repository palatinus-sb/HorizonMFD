import { isKind, upgradeWidget } from "../widgets/registry";
import { normalizeFont } from "./fonts";
import { normalizeTheme } from "./theme";
import { LAYOUT_VERSION, type Layout, type Page } from "./types";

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

/**
 * Makes a layout from the server safe to render: hand-written files may leave out arrays or have
 * widgets outside the grid. The server only checks id, name, version and pages
 * (server/src/ScDataTunnel.Core/Layouts/LayoutStore.cs).
 */
export function normalizeLayout(raw: unknown): NormalizedLayout {
  const warnings: string[] = [];
  const input = (raw ?? {}) as Partial<Layout>;
  if (typeof input.version === "number" && input.version > LAYOUT_VERSION) {
    warnings.push(`Made by a newer version of sc-data-tunnel (layout version ${input.version}); some parts may not show.`);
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
    const raw = (Array.isArray(page?.widgets) ? page.widgets : []).map((w) => (w && typeof w === "object" ? upgradeWidget(withCurrentKind(w)) : w));
    const widgets = raw.filter((w) => {
      // Widgets made before widget kinds (layout version 1) have a `type` instead: they aren't converted.
      if (w && !("kind" in w) && "type" in w) {
        older++;
        return false;
      }
      const ok = typeof w?.id === "string" && isKind(w.kind) && inGrid(w.position);
      if (!ok) warnings.push(`${name}: skipped widget "${w?.id ?? "?"}" (missing id, unknown kind, or outside the grid).`);
      return ok;
    });
    const groups = (Array.isArray(page?.groups) ? page.groups : []).filter((g) => {
      const ok = typeof g?.id === "string" && inGrid(g.position);
      if (!ok) warnings.push(`${name}: skipped group "${g?.id ?? "?"}" (missing id, or outside the grid).`);
      return ok;
    });
    const fonted = widgets.map((w) => {
      if (!("font" in w)) return w;
      const font = normalizeFont(w.font, `${name}: widget "${w.id}"`, warnings);
      const { font: _, ...rest } = w;
      return (font ? { ...rest, font } : rest) as typeof w;
    });
    return { id: page?.id || `page-${index + 1}`, name, widgets: fonted, groups: groups.map((g) => {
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

  return {
    // Saved again, it's a current layout (older widgets were left out above).
    layout: { ...input, id: String(input.id ?? ""), version: Math.max(LAYOUT_VERSION, typeof input.version === "number" ? input.version : 0), name: String(input.name ?? "Layout"), grid, pages, theme, themeFromVehicle, squareCells, font } as Layout,
    warnings,
  };
}
