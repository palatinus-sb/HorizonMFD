import type { CSSProperties } from "react";
import type { Layout } from "./types";

// A layout's theme (Layout.theme): the colors the viewer draws with (roles), plus named colors of the
// layout's own. Each becomes a CSS variable `--theme-<key>` on the viewer and editor roots, and
// widgets refer to them as `var(--theme-<key>)`, so changing a theme color recolors every widget
// that uses it.

export const THEME_ROLES = ["background", "panel", "border", "frame", "text", "muted", "accent", "active", "processing", "rejected"] as const;
export type ThemeRole = (typeof THEME_ROLES)[number];

export const ROLE_LABELS: Record<ThemeRole, string> = {
  background: "Background",
  panel: "Widgets",
  border: "Widget borders",
  frame: "Group frames",
  text: "Text",
  muted: "Dim text",
  accent: "Links and tabs",
  active: "Active",
  processing: "Processing",
  rejected: "Not sent",
};

/** The colors the viewer used before themes; a layout without a theme looks like this. */
export const DEFAULT_THEME: Record<ThemeRole, string> = {
  background: "#0b0e12",
  panel: "#12161c",
  border: "#2a313b",
  frame: "#3a434f",
  text: "#e6edf3",
  muted: "#9aa5b1",
  accent: "#58a6ff",
  active: "#3dd68c",
  processing: "#f5a524",
  rejected: "#f85149",
};

export interface ThemePreset {
  id: string;
  name: string;
  roles: Record<ThemeRole, string>;
}

export const THEME_PRESETS: readonly ThemePreset[] = [
  { id: "default", name: "Default", roles: DEFAULT_THEME },
  {
    id: "amber",
    name: "Amber",
    roles: {
      background: "#0d0a05",
      panel: "#1a1308",
      border: "#4a3511",
      frame: "#6b4c17",
      text: "#ffc46b",
      muted: "#b0844a",
      accent: "#ffa62b",
      active: "#ffd23f",
      processing: "#ff7b1c",
      rejected: "#ff4b3e",
    },
  },
  {
    id: "ice",
    name: "Ice",
    roles: {
      background: "#050b12",
      panel: "#0b1825",
      border: "#1d3b57",
      frame: "#2b5578",
      text: "#d6f1ff",
      muted: "#7fa8c4",
      accent: "#5cc8ff",
      active: "#4dfff3",
      processing: "#ffd166",
      rejected: "#ff5c7a",
    },
  },
  {
    id: "crimson",
    name: "Crimson",
    roles: {
      background: "#0e0607",
      panel: "#1b0b0e",
      border: "#4a1820",
      frame: "#6e2330",
      text: "#ffdfe2",
      muted: "#c48a92",
      accent: "#ff5d73",
      active: "#ff3048",
      processing: "#ffb347",
      rejected: "#ffffff",
    },
  },
];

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
  return vars as CSSProperties;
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

/** Every string in a layout's pages, mapped (theme references live in many places). */
export function mapLayoutStrings(layout: Layout, map: (value: string) => string): Layout {
  let changed = false;
  const walk = (value: unknown): unknown => {
    if (typeof value === "string") {
      const next = map(value);
      if (next !== value) changed = true;
      return next;
    }
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
    return value;
  };
  const pages = walk(layout.pages) as Layout["pages"];
  return changed ? { ...layout, pages } : layout;
}
