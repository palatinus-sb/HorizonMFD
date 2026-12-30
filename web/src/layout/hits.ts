import type { ValueRef } from "./types";
import { readValue, type ValueContext } from "./values";

// Hits on the ship: the telemetry has no event for them, so they are read from the hull or a shield
// face going down from one reading to the next, while nothing else explains it.

const STATE: ValueRef = { section: "vehicle", path: "state" };

/** What is compared to tell a hit. */
export interface ShipReading {
  /** The ship's name and class: values of two ships don't compare. */
  ship: string;
  mode?: string;
  /** The shields have power. */
  powered: boolean;
  /** 0–1. */
  hull?: number;
  /** 0–1 each. */
  faces: readonly (number | undefined)[];
}

/** What was hit: the hull, or a shield face by its place in the game's list. */
export type HitPart = "hull" | number;

/** A face that lowers by less than this isn't hit: 0.2 points of 100. */
const FACE_NOISE = 0.002;
const NAVIGATION = "VEHICLE_MASTER_MODE_NAVIGATION";

const objectOf = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});

/** The ship now, with these strengths. What the game doesn't send counts as shields that are up. */
export function shipReading(ctx: ValueContext, hull: number | undefined, faces: readonly (number | undefined)[]): ShipReading {
  const state = objectOf(readValue(ctx, STATE).value);
  const power = objectOf(state.power);
  const { mode } = objectOf(state.master_mode);
  return {
    ship: `${String(state.name)} ${String(state.class_name)}`,
    mode: typeof mode === "string" ? mode : undefined,
    powered: power.shield_generators !== false && power.shield_emitters !== false,
    hull,
    faces,
  };
}

/** The parts hit between two readings. Shields that are switched off or go down for NAV mode aren't. */
export function hitsBetween(before: ShipReading, after: ShipReading): HitPart[] {
  if (before.ship !== after.ship || before.faces.length !== after.faces.length) return [];
  const hits: HitPart[] = [];
  if (before.hull !== undefined && after.hull !== undefined && after.hull < before.hull) hits.push("hull");
  if (!after.powered || after.mode === NAVIGATION || after.mode !== before.mode) return hits;
  after.faces.forEach((face, i) => {
    const last = before.faces[i];
    if (face !== undefined && last !== undefined && last - face > FACE_NOISE) hits.push(i);
  });
  return hits;
}
