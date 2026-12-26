import type { Severity } from "../layout/severity";
import { themeRef } from "../layout/theme";
import type { WidgetState } from "../layout/types";

// What the ship & player indicators (shield, quantum, vital) share: their caution, warning and critical
// colors and states.

export const SEVERITY_DEFAULTS = {
  caution: themeRef("processing"),
  warning: themeRef("rejected"),
} as const;

/**
 * The editor previews a severity as a state: normal is idle, caution processing, warning active and
 * critical pressed (a readout never takes presses, so its cell only looks pressed when told to).
 */
export const SEVERITY_STATE: Record<Severity, WidgetState> = { normal: "idle", caution: "processing", warning: "active", critical: "pressed" };
export const SEVERITY_STATES: readonly WidgetState[] = ["idle", "processing", "active", "pressed"];
export const SEVERITY_STATE_LABELS: Partial<Record<WidgetState, string>> = { idle: "Normal", processing: "Caution", active: "Warning", pressed: "Critical" };

/** The severity the editor's preview forces, if any. */
export function forcedSeverity(forced: WidgetState | undefined): Severity | undefined {
  return forced === undefined ? undefined : (Object.keys(SEVERITY_STATE) as Severity[]).find((s) => SEVERITY_STATE[s] === forced);
}

/**
 * An indicator saved with the older separate `glyph` field (before IconRef took glyphs): it
 * becomes the icon, unless the widget also had an uploaded image, which won then.
 */
export function upgradeGlyph(raw: Record<string, unknown>): Record<string, unknown> {
  if (!("glyph" in raw)) return raw;
  const { glyph, ...rest } = raw;
  if (rest.icon === undefined && typeof glyph === "string" && glyph !== "") rest.icon = { glyph };
  return rest;
}
