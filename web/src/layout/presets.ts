import { customColors, DEFAULT_THEME, type ThemeRole } from "./theme";
import type { Layout } from "./types";
import { getPath, type ValueContext } from "./values";

// Theme presets after the game's ship manufacturers, and matching a layout to the ship the player sits in.
//
// CIG publishes no per-manufacturer HUD palette, so each one is read off in-game MFD screenshots:
// - RSI (Galaxy): dark blue-grey, light blue, near-white when on, orange accents (processing).
// - Drake: monochrome amber, cream when on, a green status LED.
// - Aegis: slate, ice cyan, yellow when on; its red physical switches give the not-sent color.
// - Anvil (Paladin): dark teal, mint, yellow when on.
// - Origin: navy, blue, yellow when on.
// - MISC: brown-black, gold, teal when on.
// - Crusader: navy, blue, white when on.
// - ARGO: black, orange buttons and labels, olive-yellow when on.
// - Consolidated Outland: slate, cyan, yellow when on.
// - Greycat: charcoal, mint, amber when on.
// - Aopoa (San'tok.yāi): glowing cyan on deep teal, coral when selected.
// - Gatac: holographic violet, yellow when on, cyan accents.
// - Esperia (Talon): red-lit, lavender-white when on, an orange-red holographic switch panel.
// - Banu: red-orange, yellow when on, cyan edge glow.
// - Mirai: coral-pink, periwinkle when on, cyan accents.
// Colors a screenshot doesn't show (often processing or not sent) are picked to stand apart from the rest.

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
): Roles {
  return { background, frame, text, muted, standby, active, processing, rejected };
}

export const THEME_PRESETS: readonly ThemePreset[] = [
  { id: "default", name: "Default", roles: DEFAULT_THEME, match: [] },
  { id: "rsi", name: "RSI", match: ["rsi", "roberts space"], roles: roles("#141a24", "#3c4a60", "#e8eef8", "#8a98ae", "#a8c4f0", "#e2ebff", "#f08a2a", "#ff4a3d") },
  { id: "drake", name: "Drake", match: ["drake", "drak"], roles: roles("#140e08", "#5a3a1e", "#f5d6a8", "#8a6a48", "#f2a04e", "#ffdcae", "#6fd36a", "#ff4a3d") },
  { id: "aegis", name: "Aegis", match: ["aegis", "aegs"], roles: roles("#121920", "#36444f", "#eef3f6", "#7f8c96", "#6cd2ea", "#f2e64a", "#f0a040", "#e8303e") },
  { id: "anvil", name: "Anvil", match: ["anvil", "anvl"], roles: roles("#0b1513", "#2c4a44", "#d8f5ea", "#5f8a80", "#3fdcae", "#e6d84a", "#ff9a3c", "#ff4a3d") },
  { id: "origin", name: "Origin", match: ["origin", "orig"], roles: roles("#08121c", "#2a4560", "#eef4fa", "#7f92a8", "#4aa8ff", "#f0e84a", "#ff8a3c", "#ff4a5a") },
  { id: "misc", name: "MISC", match: ["misc", "musashi"], roles: roles("#12110d", "#4a4434", "#eadcbc", "#7d7260", "#c9a95e", "#3fc4a8", "#e6f7f2", "#ff4a3d") },
  { id: "crusader", name: "Crusader", match: ["crusader", "crus"], roles: roles("#0a1220", "#2a3c58", "#e6eefb", "#7f93ad", "#4a9cf0", "#e6ecff", "#f5b942", "#ff4a5a") },
  { id: "argo", name: "ARGO", match: ["argo"], roles: roles("#070605", "#6a3618", "#f2ece4", "#8a817a", "#ff6a24", "#d8c63a", "#4fd18b", "#ff3b30") },
  { id: "consolidated-outland", name: "Consolidated Outland", match: ["consolidated outland", "cnou"], roles: roles("#161c21", "#3a4650", "#eef2f4", "#8e9aa3", "#34c6d4", "#ece44c", "#f0a040", "#ff4a3d") },
  { id: "greycat", name: "Greycat", match: ["greycat", "grin"], roles: roles("#121513", "#3a4a40", "#e8f2ec", "#7f8f86", "#7fdca0", "#e8b030", "#4fd8e8", "#e8403e") },
  { id: "aopoa", name: "Aopoa", match: ["aopoa", "xnaa"], roles: roles("#071a1e", "#1f5458", "#e2fbfb", "#6a9aa0", "#3fe6e6", "#ff6a5a", "#e6fbff", "#ffd23f") },
  { id: "gatac", name: "Gatac", match: ["gatac", "gama"], roles: roles("#0c0816", "#4a3690", "#ece8ff", "#8f86b0", "#8a64ff", "#f2dc4a", "#4fd8ff", "#ff3048") },
  { id: "esperia", name: "Esperia", match: ["esperia", "espr"], roles: roles("#0e0808", "#5a2224", "#f2eef0", "#9a8288", "#e8343e", "#dcd8f4", "#ff6a3c", "#ffd23f") },
  { id: "banu", name: "Banu", match: ["banu"], roles: roles("#0e0605", "#5a2018", "#ffe2d4", "#9a6a5e", "#ff4a30", "#e8d04a", "#4fd8e8", "#c07cff") },
  { id: "mirai", name: "Mirai", match: ["mirai", "mrai"], roles: roles("#0c0d13", "#3a3446", "#f2f0f6", "#8c8a9a", "#f0587a", "#8f8cf0", "#4fd8e0", "#ffd23f") },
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
  const manufacturer = text("manufacturer");
  const className = text("class_name");
  const preset = presetForManufacturer(manufacturer) ?? presetForManufacturer(className);
  return { source: manufacturer ?? className, preset };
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
