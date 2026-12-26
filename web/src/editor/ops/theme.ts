import { uniqueId } from "../../layout/fit";
import type { ThemePreset } from "../../layout/presets";
import { DEFAULT_THEME, THEME_KEY, THEME_ROLES, customColors, fullTheme, isRole, mapLayoutStrings, themeRef } from "../../layout/theme";
import { cleanFont } from "../../layout/fonts";
import type { Layout, TextFont } from "../../layout/types";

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
