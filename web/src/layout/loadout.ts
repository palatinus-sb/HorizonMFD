import { toNumber } from "./values";

// What the player wears and carries (log_loadout, LogLoadout in
// server/src/HorizonMFD.Core/GameLog/game_log.proto), read by the app from the game's log.

export const ARMOR_SLOTS = ["helmet", "torso", "arms", "legs", "backpack", "undersuit"] as const;
export type ArmorSlot = (typeof ARMOR_SLOTS)[number];

export type ArmorWeight = "light" | "medium" | "heavy";

export interface ArmorPiece {
  name: string;
  /** None for what has no weight class, e.g. an undersuit. */
  weight?: ArmorWeight;
  /** A helmet that isn't on the head. */
  stowed: boolean;
}

/** A weapon or tool with a place on the player. */
export interface CarriedItem {
  name: string;
  inHand: boolean;
  /** Magazine, optics, module… */
  parts: string[];
}

export interface Supply {
  name: string;
  count: number;
}

export interface LoadoutReading {
  armor: Partial<Record<ArmorSlot, ArmorPiece>>;
  /** Weapons, then tools. */
  items: CarriedItem[];
  supplies: Supply[];
}

const WEIGHTS: Record<string, ArmorWeight> = { ARMOR_WEIGHT_LIGHT: "light", ARMOR_WEIGHT_MEDIUM: "medium", ARMOR_WEIGHT_HEAVY: "heavy" };

type Raw = Record<string, unknown>;

/** The named items of a list; anything else in it is left out. */
function named(raw: unknown): (Raw & { name: string })[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is Raw & { name: string } => !!item && typeof item === "object" && typeof (item as Raw).name === "string" && (item as Raw).name !== "");
}

function pieceOf(raw: unknown): ArmorPiece | undefined {
  const [piece] = named([raw]);
  return piece && { name: piece.name, weight: WEIGHTS[String(piece.weight)], stowed: piece.stowed === true };
}

/** The loadout message, or undefined when it has nothing worn or carried. */
export function loadoutOf(raw: unknown): LoadoutReading | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const data = raw as Raw;
  const armor: LoadoutReading["armor"] = {};
  for (const slot of ARMOR_SLOTS) {
    const piece = pieceOf(data[slot]);
    if (piece) armor[slot] = piece;
  }
  const items = [...named(data.weapons), ...named(data.utilities)].map((item) => ({ name: item.name, inHand: item.in_hand === true, parts: named(item.parts).map((part) => part.name) }));
  const supplies = named(data.supplies).map((supply) => ({ name: supply.name, count: Math.max(1, toNumber(supply.count) ?? 1) }));
  return Object.keys(armor).length > 0 || items.length > 0 || supplies.length > 0 ? { armor, items, supplies } : undefined;
}
