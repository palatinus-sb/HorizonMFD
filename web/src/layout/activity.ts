import { toNumber } from "./values";

// What happened to the player (log_activity, LogActivity in
// server/src/HorizonMFD.Core/GameLog/game_log.proto), read by the app from the game's log.

export const EVENT_TYPES = ["contract", "objective", "injury", "vehicle", "blueprint", "quantum", "hangar", "zone", "jurisdiction"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** All but those that come so often that they would push the others out. */
export const DEFAULT_EVENT_TYPES: readonly EventType[] = ["contract", "injury", "vehicle", "blueprint", "hangar"];

export interface ActivityPreset {
  id: string;
  label: string;
  types: readonly EventType[];
}

/** Ready-made picks of event types. The first is what a new widget shows. */
export const ACTIVITY_PRESETS: readonly ActivityPreset[] = [
  { id: "highlights", label: "Highlights", types: DEFAULT_EVENT_TYPES },
  { id: "all", label: "Everything", types: EVENT_TYPES },
  { id: "combat", label: "Combat", types: ["injury", "vehicle"] },
  { id: "contracts", label: "Contracts and blueprints", types: ["contract", "blueprint"] },
  { id: "travel", label: "Ship movement", types: ["quantum", "hangar", "zone", "jurisdiction"] },
];

/** The preset that shows just these types, in any order. */
export function presetOfTypes(types: readonly EventType[]): ActivityPreset | undefined {
  const picked = new Set(types);
  return ACTIVITY_PRESETS.find((p) => p.types.length === picked.size && p.types.every((type) => picked.has(type)));
}

export interface ActivityEvent {
  /** Epoch ms. */
  at: number;
  type: EventType;
  text: string;
  /** Set for what isn't good news. */
  tone?: "caution" | "bad";
}

const TYPES: Record<string, EventType> = {
  LOG_EVENT_TYPE_CONTRACT: "contract",
  LOG_EVENT_TYPE_OBJECTIVE: "objective",
  LOG_EVENT_TYPE_INJURY: "injury",
  LOG_EVENT_TYPE_VEHICLE_DESTROYED: "vehicle",
  LOG_EVENT_TYPE_BLUEPRINT: "blueprint",
  LOG_EVENT_TYPE_QUANTUM_TRAVEL: "quantum",
  LOG_EVENT_TYPE_HANGAR: "hangar",
  LOG_EVENT_TYPE_ZONE: "zone",
  LOG_EVENT_TYPE_JURISDICTION: "jurisdiction",
};
const TONES: Record<string, ActivityEvent["tone"]> = { LOG_EVENT_TONE_CAUTION: "caution", LOG_EVENT_TONE_BAD: "bad" };

/** The events of these types in a log message, in its order (the newest first). */
export function eventsOf(raw: unknown, types: readonly EventType[]): ActivityEvent[] {
  const list = raw && typeof raw === "object" ? (raw as Record<string, unknown>).events : undefined;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item: unknown) => {
    if (!item || typeof item !== "object") return [];
    const { at_unix_ms, type, text, tone } = item as Record<string, unknown>;
    const at = toNumber(at_unix_ms);
    const known = TYPES[String(type)];
    return at !== undefined && known && types.includes(known) && typeof text === "string" && text !== "" ? [{ at, type: known, text, tone: TONES[String(tone)] }] : [];
  });
}

/** The time of day, as this device writes it. */
export function eventTime(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
