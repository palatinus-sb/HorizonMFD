import type { CSSProperties } from "react";
import type { Layout } from "./types";

// A layout's theme (Layout.theme): the colors the viewer draws with (roles), plus named colors of the
// layout's own. Each becomes a CSS variable `--theme-<key>` on the viewer and editor roots, and
// widgets refer to them as `var(--theme-<key>)`, so changing a theme color recolors every widget
// that uses it.

export const THEME_ROLES = ["background", "frame", "text", "muted", "standby", "active", "processing", "rejected", "success", "info"] as const;
export type ThemeRole = (typeof THEME_ROLES)[number];

export const ROLE_LABELS: Record<ThemeRole, string> = {
  background: "Background",
  frame: "Group frames",
  text: "Text",
  muted: "Dim text",
  standby: "Standby",
  active: "Active",
  processing: "Processing",
  rejected: "Not sent",
  success: "Available",
  info: "Info",
};

/**
 * The colors a layout without a theme draws with. Widget fills and borders aren't theme colors: each
 * widget design decides its own. Standby is a button's color at rest, active its color when held or on;
 * active is also the viewer's highlight (ui/layoutTheme.ts). Success is a green for "available" or "done" states, info a blue for
 * what is fine and only good to know (a full shield, the quantum drive spooling), for widgets that
 * choose them.
 */
export const DEFAULT_THEME: Record<ThemeRole, string> = {
  background: "#07090c",
  frame: "#3a434f",
  text: "#e6edf3",
  muted: "#9aa5b1",
  standby: "#629adb",
  active: "#3dd68c",
  processing: "#f5a524",
  rejected: "#f85149",
  success: "#3fcf8e",
  info: "#56c8f5",
};

/** Theme keys: roles and named colors. */
export const THEME_KEY = /^[a-z][a-z0-9-]{0,31}$/;

const REF = /^var\(--theme-([a-z][a-z0-9-]{0,31})\)$/;

export function isRole(key: string): key is ThemeRole {
  return (THEME_ROLES as readonly string[]).includes(key);
}

/** How a widget color refers to a theme color. */
export function themeRef(key: string): string {
  return `var(--theme-${key})`;
}

/** The theme key a color refers to, if it is a reference. */
export function themeKeyOf(color: string | undefined): string | undefined {
  return color === undefined ? undefined : REF.exec(color.trim())?.[1];
}

/** The defaults with the layout's colors over them: every role is there. */
export function fullTheme(theme: Record<string, string> | undefined): Record<string, string> {
  return { ...DEFAULT_THEME, ...theme };
}

/** The layout's named colors (not roles), in their order. */
export function customColors(theme: Record<string, string> | undefined): [string, string][] {
  return Object.entries(theme ?? {}).filter(([key]) => !isRole(key));
}

/** The CSS variables for a theme, for a root element's style. */
export function themeVars(theme: Record<string, string> | undefined): CSSProperties {
  const vars: Record<string, string> = {};
  for (const [key, color] of Object.entries(fullTheme(theme))) vars[`--theme-${key}`] = color;
  return vars;
}

/** A color to show for `color`: a reference resolved against the theme (one level), else itself. */
export function resolveColor(color: string | undefined, theme: Record<string, string> | undefined): string | undefined {
  const key = themeKeyOf(color);
  if (key === undefined) return color;
  const value = fullTheme(theme)[key];
  return value === undefined || themeKeyOf(value) !== undefined ? undefined : value;
}

/** The text a color field shows: "theme: accent" for a reference. */
export function colorInputText(color: string | undefined): string {
  const key = themeKeyOf(color);
  return key === undefined ? (color ?? "") : `theme: ${key}`;
}

/** The color a color field's text means: "theme: accent" is a reference. */
export function parseColorInput(text: string): string | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  const named = /^theme:\s*([a-z][a-z0-9-]{0,31})$/i.exec(trimmed);
  return named ? themeRef(named[1].toLowerCase()) : text;
}

/** Keeps only valid keys with string colors; reports what it dropped. */
export function normalizeTheme(raw: unknown, warnings: string[]): Record<string, string> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    warnings.push("Skipped the theme (not an object of colors).");
    return undefined;
  }
  const theme: Record<string, string> = {};
  for (const [key, color] of Object.entries(raw)) {
    if (THEME_KEY.test(key) && typeof color === "string" && color.trim() !== "") theme[key] = color;
    else warnings.push(`Skipped the theme color "${key}" (names are lowercase letters, digits and dashes; colors are text).`);
  }
  return Object.keys(theme).length > 0 ? theme : undefined;
}

/** Every string inside `value`, mapped; the same object when none changed. */
export function mapStrings<T>(value: T, map: (s: string) => string): T {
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

/** Every string in a layout's pages, mapped (theme references live in many places). */
export function mapLayoutStrings(layout: Layout, map: (value: string) => string): Layout {
  const pages = mapStrings(layout.pages, map);
  return pages === layout.pages ? layout : { ...layout, pages };
}
