import { customColors, DEFAULT_THEME, type ThemeRole } from "./theme";
import type { Layout } from "./types";
import { getPath, type ValueContext } from "./values";

// Theme presets after the game's ship manufacturers, and matching a layout to the ship the player sits in.
//
// CIG publishes no per-manufacturer HUD palette, so each one is read off in-game MFD screenshots:
// - RSI (Galaxy): dark blue-grey, a muted blue, pale blue when on, orange accents (processing).
// - Drake: monochrome amber, brighter when on, a green status LED.
// - Aegis: slate, ice cyan, yellow when on; its red physical switches give the not-sent color.
// - Anvil (Paladin): dark teal, mint, brighter when on.
// - Origin: navy, blue, yellow when on.
// - MISC: brown-black, gold, teal when on.
// - Crusader: navy, blue, sky blue when on.
// - ARGO: black, orange buttons and labels, olive-yellow when on.
// - Consolidated Outland: slate, cyan, yellow when on.
// - Greycat: charcoal, mint, amber when on.
// - Aopoa (San'tok.yāi): glowing cyan on deep teal, coral when selected.
// - Gatac: holographic violet, cyan when on, yellow accents (processing).
// - Esperia (Talon): red on dark red panels, pale blue-white when on.
// - Banu: red-orange, yellow when on, cyan edge glow.
// - Mirai: coral-pink, periwinkle when on, cyan accents.
// Colors a screenshot doesn't show (often processing, not sent, success and info) are picked to stand apart from the rest.
// Resting (standby) colors are muted, and backgrounds kept near black (Esperia's is dark red), so lit colors stand out.

export interface ThemePreset {
  id: string;
  name: string;
  roles: Record<ThemeRole, string>;
  /**
   * Lowercase words or phrases a telemetry manufacturer (or class name) may carry: the name, a short
   * name and the game's code (e.g. DRAK in DRAK_Cutlass_Black). The format the game sends isn't known yet.
   */
  match: string[];
}

type Roles = Record<ThemeRole, string>;

function roles(
  background: string,
  frame: string,
  text: string,
  muted: string,
  standby: string,
  active: string,
  processing: string,
  rejected: string,
  success: string,
  info: string,
): Roles {
  return { background, frame, text, muted, standby, active, processing, rejected, success, info };
}

export const THEME_PRESETS: readonly ThemePreset[] = [
  { id: "default", name: "Default", roles: DEFAULT_THEME, match: [] },
  { id: "rsi", name: "RSI", match: ["rsi", "roberts space"], roles: roles("#0c1016", "#3c4a60", "#e8eef8", "#8a98ae", "#6288be", "#a6cbff", "#f08a2a", "#ff4a3d", "#4fd8a0", "#4f9cf5") },
  { id: "drake", name: "Drake", match: ["drake", "drak"], roles: roles("#0c0805", "#5a3a1e", "#f5d6a8", "#8a6a48", "#c98a4a", "#ffad3e", "#6fd36a", "#ff4a3d", "#a6d65a", "#62b0e0") },
  { id: "aegis", name: "Aegis", match: ["aegis", "aegs"], roles: roles("#0b0f13", "#36444f", "#eef3f6", "#7f8c96", "#7ac1d3", "#f2e64a", "#f0a040", "#e8303e", "#4fe0a0", "#5aa0ff") },
  { id: "anvil", name: "Anvil", match: ["anvil", "anvl"], roles: roles("#070d0b", "#2c4a44", "#d8f5ea", "#5f8a80", "#55b094", "#5cf5c8", "#ff9a3c", "#ff4a3d", "#6be36b", "#5ab4ff") },
  { id: "origin", name: "Origin", match: ["origin", "orig"], roles: roles("#050b11", "#2a4560", "#eef4fa", "#7f92a8", "#5a9bdb", "#f0e84a", "#ff8a3c", "#ff4a5a", "#4fe08a", "#5fd4f0") },
  { id: "misc", name: "MISC", match: ["misc", "musashi"], roles: roles("#0b0a08", "#4a4434", "#eadcbc", "#7d7260", "#b59e69", "#3fc4a8", "#e6f7f2", "#ff4a3d", "#8fd45a", "#6ab0e8") },
  { id: "crusader", name: "Crusader", match: ["crusader", "crus"], roles: roles("#060b13", "#2a3c58", "#e6eefb", "#7f93ad", "#3f80c4", "#74bcff", "#f5b942", "#ff4a5a", "#4fdc96", "#9a94ff") },
  { id: "argo", name: "ARGO", match: ["argo"], roles: roles("#040403", "#6a3618", "#f2ece4", "#8a817a", "#dc7044", "#d8c63a", "#4fd18b", "#ff3b30", "#8fd84a", "#5ab0f0") },
  { id: "consolidated-outland", name: "Consolidated Outland", match: ["consolidated outland", "cnou"], roles: roles("#0d1114", "#3a4650", "#eef2f4", "#8e9aa3", "#58b4be", "#ece44c", "#f0a040", "#ff4a3d", "#4fe08a", "#5c9cff") },
  { id: "greycat", name: "Greycat", match: ["greycat", "grin"], roles: roles("#0b0d0b", "#3a4a40", "#e8f2ec", "#7f8f86", "#87c99d", "#e8b030", "#4fd8e8", "#e8403e", "#5fe070", "#5a9cff") },
  { id: "aopoa", name: "Aopoa", match: ["aopoa", "xnaa"], roles: roles("#041012", "#1f5458", "#e2fbfb", "#6a9aa0", "#68d3d2", "#ff6a5a", "#e6fbff", "#ffd23f", "#5ff0a0", "#5a9cff") },
  { id: "gatac", name: "Gatac", match: ["gatac", "gama"], roles: roles("#07050d", "#4a3690", "#ece8ff", "#8f86b0", "#7c65d4", "#6bdeff", "#f2dc4a", "#ff3048", "#5fe8a0", "#5a9cff") },
  { id: "esperia", name: "Esperia", match: ["esperia", "espr"], roles: roles("#26080b", "#7d2a2c", "#eceef8", "#a68c92", "#d04440", "#b4c6f6", "#ff9a3c", "#ffd23f", "#6fd88a", "#6aa8f0") },
  { id: "banu", name: "Banu", match: ["banu"], roles: roles("#080403", "#5a2018", "#ffe2d4", "#9a6a5e", "#da5945", "#e8d04a", "#4fd8e8", "#c07cff", "#8fe05a", "#6a9cff") },
  { id: "mirai", name: "Mirai", match: ["mirai", "mrai"], roles: roles("#07080b", "#3a3446", "#f2f0f6", "#8c8a9a", "#cf6075", "#8f8cf0", "#4fd8e0", "#ffd23f", "#5fe0b0", "#4f9cff") },
];

/** The text's words, lowercase: "DRAK_Cutlass_Black" → drak cutlass black. */
function words(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/**
 * The preset for a manufacturer name or code, if one matches. Whole words only, so a code never
 * matches inside another word (MISC is not in "miscellaneous"); phrases match as consecutive words.
 */
export function presetForManufacturer(text: string | undefined): ThemePreset | undefined {
  if (!text) return undefined;
  const joined = ` ${words(text).join(" ")} `;
  return THEME_PRESETS.find((p) => p.match.some((m) => joined.includes(` ${words(m).join(" ")} `)));
}

/** What live telemetry says about the ship the player sits in. */
export interface VehicleMatch {
  /** The raw text matched on: the manufacturer, else the class name. Undefined outside a ship. */
  source?: string;
  preset?: ThemePreset;
}

export function vehicleMatch(ctx: ValueContext): VehicleMatch {
  const data = ctx.sections.vehicle?.data;
  const text = (path: string) => {
    const v = getPath(data, path);
    return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
  };
  // The section is a VehicleFrame: the ship's identity is under `state`. Top-level fields are read too,
  // for proto sources that flatten it.
  const field = (name: string) => text(`state.${name}`) ?? text(name);
  const candidates = [field("manufacturer"), field("class_name"), field("name")].filter((t) => t !== undefined);
  for (const source of candidates) {
    const preset = presetForManufacturer(source);
    if (preset) return { source, preset };
  }
  return { source: candidates[0], preset: undefined };
}

/**
 * The theme to draw with: the layout's own, or, when it follows the ship (`themeFromVehicle`) and the
 * ship's manufacturer has a preset, that preset's colors with the layout's named colors kept.
 */
export function effectiveTheme(layout: Pick<Layout, "theme" | "themeFromVehicle"> | null | undefined, ctx: ValueContext): Record<string, string> | undefined {
  if (!layout?.themeFromVehicle) return layout?.theme;
  const preset = vehicleMatch(ctx).preset;
  if (!preset) return layout.theme;
  return { ...preset.roles, ...Object.fromEntries(customColors(layout.theme)) };
}
