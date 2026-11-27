import { normalizeTheme } from "./theme";
import { LAYOUT_VERSION, type Layout, type Page } from "./types";

export interface NormalizedLayout {
  layout: Layout;
  /** Things the viewer had to fill in or skip, for a hint next to a hand-written layout. */
  warnings: string[];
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

  const pages: Page[] = (Array.isArray(input.pages) ? input.pages : []).map((page, index) => {
    const name = page?.name || `Page ${index + 1}`;
    const widgets = (Array.isArray(page?.widgets) ? page.widgets : []).filter((w) => {
      const ok = typeof w?.id === "string" && typeof w.type === "string" && inGrid(w.position);
      if (!ok) warnings.push(`${name}: skipped widget "${w?.id ?? "?"}" (missing id or type, or outside the grid).`);
      return ok;
    });
    const groups = (Array.isArray(page?.groups) ? page.groups : []).filter((g) => {
      const ok = typeof g?.id === "string" && inGrid(g.position);
      if (!ok) warnings.push(`${name}: skipped group "${g?.id ?? "?"}" (missing id, or outside the grid).`);
      return ok;
    });
    return { id: page?.id || `page-${index + 1}`, name, widgets, groups: groups.map((g) => ({ ...g, frame: g.frame ?? "line" })) };
  });
  if (pages.length === 0) pages.push({ id: "page-1", name: "Page 1", groups: [], widgets: [] });
  const theme = normalizeTheme(input.theme, warnings);
  const themeFromVehicle = input.themeFromVehicle === true ? true : undefined;

  return {
    layout: { ...input, id: String(input.id ?? ""), version: input.version ?? LAYOUT_VERSION, name: String(input.name ?? "Layout"), grid, pages, theme, themeFromVehicle } as Layout,
    warnings,
  };
}
