import type { CSSProperties } from "react";
import type { TextFont } from "./types";

// Widget text fonts (Layout.font, and a text widget's own `font` over it). They become CSS variables:
// the layout's on the viewer and editor roots, a widget's on its cell (gridParts.tsx, WidgetCell
// works out `--text-scale` and the family from them). Kinds multiply their text sizes by
// `var(--text-scale)`.

export interface FontPreset {
  id: string;
  label: string;
  family: string;
}

/** Font families most devices have. Any other CSS font-family list can be typed in. */
export const FONT_PRESETS: FontPreset[] = [
  { id: "system", label: "System", family: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
  { id: "condensed", label: "Condensed", family: '"Bahnschrift Condensed", "Roboto Condensed", "Arial Narrow", sans-serif-condensed, sans-serif' },
  { id: "rounded", label: "Rounded", family: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Nunito", sans-serif' },
  { id: "serif", label: "Serif", family: 'ui-serif, Georgia, "Times New Roman", serif' },
  { id: "mono", label: "Monospace", family: '"Cascadia Mono", Consolas, ui-monospace, monospace' },
];

/** The monospace stack the screen-like widgets (memo, gauge numbers) keep unless a widget sets its own font. */
export const MONO_FAMILY = FONT_PRESETS.find((p) => p.id === "mono")!.family;

export const FONT_SIZE = { min: 50, max: 200, default: 100 } as const;
const MAX_FAMILY = 200;
/** Characters that have no place in a font-family list. */
const BAD_FAMILY = /[;{}<>\\]/;

export function presetOf(family: string | undefined): FontPreset | undefined {
  return family === undefined ? undefined : FONT_PRESETS.find((p) => p.family === family);
}

/** A short name for the layout's font family, e.g. "System" or "Custom". */
export function layoutFamilyName(font: TextFont | undefined): string {
  if (!font?.family) return "System";
  return presetOf(font.family)?.label ?? "Custom";
}

export function isFamily(family: string): boolean {
  const trimmed = family.trim();
  return trimmed !== "" && trimmed.length <= MAX_FAMILY && !BAD_FAMILY.test(trimmed);
}

export function clampFontSize(size: number): number {
  return Math.min(FONT_SIZE.max, Math.max(FONT_SIZE.min, Math.round(size)));
}

/** A font with nothing set is no font. */
export function cleanFont(font: TextFont | undefined): TextFont | undefined {
  if (!font) return undefined;
  const out: TextFont = {};
  if (font.family !== undefined && isFamily(font.family)) out.family = font.family;
  // 100 % is kept: on a widget it undoes the layout's size.
  if (font.size !== undefined && Number.isFinite(font.size)) out.size = clampFontSize(font.size);
  return out.family === undefined && out.size === undefined ? undefined : out;
}

/** Keeps a saved font's valid parts; reports what it dropped. */
export function normalizeFont(raw: unknown, where: string, warnings: string[]): TextFont | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    warnings.push(`${where}: skipped the font (not an object).`);
    return undefined;
  }
  const { family, size } = raw as Record<string, unknown>;
  if (family !== undefined && !(typeof family === "string" && isFamily(family))) warnings.push(`${where}: skipped the font family (text up to ${MAX_FAMILY} characters, without ; { } < > \\).`);
  if (size !== undefined && !(typeof size === "number" && Number.isFinite(size))) warnings.push(`${where}: skipped the font size (a number, ${FONT_SIZE.min}–${FONT_SIZE.max} %).`);
  return cleanFont({ family: typeof family === "string" ? family : undefined, size: typeof size === "number" ? size : undefined });
}

function vars(font: TextFont | undefined, prefix: "layout" | "widget" | "group"): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  if (font?.family) out[`--${prefix}-font`] = font.family;
  if (font?.size !== undefined) out[`--${prefix}-text-scale`] = font.size / 100;
  return out;
}

/** The layout's font as CSS variables, for a root element's style (next to themeVars). */
export function layoutFontVars(font: TextFont | undefined): CSSProperties {
  return vars(font, "layout") as CSSProperties;
}

/** A group title's font as CSS variables, for its frame. */
export function groupFontVars(font: TextFont | undefined): CSSProperties {
  return vars(font, "group") as CSSProperties;
}

/** A widget's own font as CSS variables, for its cell. */
export function widgetFontVars(font: TextFont | undefined): CSSProperties {
  return vars(font, "widget") as CSSProperties;
}
