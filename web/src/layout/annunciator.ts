import { truthy } from "./conditions";

// The game's annunciators (vehicle › state.annunciators.*, VehicleAnnunciator.AnnunciatorState in
// proto/sc/game/telemetry/v1/types.proto) arrive as enum names, e.g. "ANNUNCIATOR_STATE_MAJOR_FLASHING".
// MINOR is a caution, MAJOR a warning; each comes steady (ON) or FLASHING.

export type AnnunciatorLevel = "off" | "nominal" | "caution" | "warning";

export interface Annunciator {
  level: AnnunciatorLevel;
  flashing: boolean;
}

const OFF: Annunciator = { level: "off", flashing: false };

const BY_SUFFIX: [suffix: string, annunciator: Annunciator][] = [
  ["_NOMINAL", { level: "nominal", flashing: false }],
  ["_OFF", OFF],
  ["_MINOR_ON", { level: "caution", flashing: false }],
  ["_MINOR_FLASHING", { level: "caution", flashing: true }],
  ["_MAJOR_ON", { level: "warning", flashing: false }],
  ["_MAJOR_FLASHING", { level: "warning", flashing: true }],
];

/**
 * What an annunciator shows for a value. Annunciator enum names map to their level; other enum names
 * (UNSPECIFIED, unknown) and missing values are off. Anything else is a plain lamp: a steady warning
 * when truthy, so a yes/no field works too.
 */
export function annunciatorFor(value: unknown): Annunciator {
  if (typeof value === "string" && /^[A-Z0-9_]+$/.test(value)) {
    const match = BY_SUFFIX.find(([suffix]) => value.endsWith(suffix));
    if (match) return match[1];
    if (value.includes("_")) return OFF;
  }
  return truthy(value) ? { level: "warning", flashing: false } : OFF;
}
