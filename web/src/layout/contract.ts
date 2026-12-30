import { toNumber } from "./values";

// The contract the player tracks (actor › state.tracked_contract.details, ContractDetails in
// proto/sc/game/telemetry/v1/types.proto), and all the player holds (log_contracts, LogContracts in
// server/src/HorizonMFD.Core/GameLog/game_log.proto), which the app reads from the game's log.

export interface ContractReading {
  /** The contract's, not the mission's: the same each time it is taken. */
  id?: string;
  title: string;
  giver?: string;
  /** What to do now. */
  objective?: string;
  done: number;
  /** 0 when the game doesn't say. */
  total: number;
  /** When it runs out, ms, on the clock `timeLeft` works out. */
  endsAt?: number;
}

const text = (raw: unknown): string | undefined => (typeof raw === "string" && raw.trim() !== "" ? raw.trim() : undefined);
const count = (raw: unknown): number => Math.max(0, Math.trunc(toNumber(raw) ?? 0));

/** The contract in a details message, or undefined without one. */
export function contractOf(raw: unknown): ContractReading | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const c = raw as Record<string, unknown>;
  const current = c.current_objective && typeof c.current_objective === "object" ? (c.current_objective as Record<string, unknown>).text : undefined;
  const objective = text(current);
  const title = text(c.title);
  if (title === undefined && objective === undefined) return undefined;
  const total = count(c.objectives_total);
  return {
    id: text(c.contract_id),
    title: title ?? "",
    giver: text(c.giver_name),
    objective,
    done: Math.min(count(c.objectives_completed), total),
    total,
    endsAt: toNumber(c.ends_at_unix_ms),
  };
}

/** One in the list of all held. */
export interface HeldContract {
  /** Its mission's id; none for a tracked one the log doesn't have. */
  id?: string;
  /** The id the telemetry has for it, the same each time the contract is taken. */
  definitionId?: string;
  title: string;
  /** What is left to do. */
  objectives: string[];
  done: number;
  /** 0 when the log has no objectives of it. */
  total: number;
  tracked: boolean;
}

/** The contracts in a log message, in its order (the newest first). */
function logContracts(raw: unknown): HeldContract[] {
  const list = raw && typeof raw === "object" ? (raw as Record<string, unknown>).contracts : undefined;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item: unknown) => {
    if (!item || typeof item !== "object") return [];
    const c = item as Record<string, unknown>;
    const id = text(c.id);
    const title = text(c.title);
    if (id === undefined || title === undefined) return [];
    const objectives = (Array.isArray(c.objectives) ? c.objectives : []).filter((o): o is Record<string, unknown> => !!o && typeof o === "object");
    const open = objectives.filter((o) => o.state === "OBJECTIVE_STATE_OPEN").flatMap((o) => text(o.text) ?? []);
    return [{ id, definitionId: text(c.definition_id), title, objectives: open, done: Math.min(count(c.objectives_completed), objectives.length), total: objectives.length, tracked: false }];
  });
}

/**
 * All contracts held, the tracked one first. It is found in the log's by the telemetry's id for it, else by its title,
 * and shows the progress the game sends for it.
 */
export function heldContracts(raw: unknown, tracked: ContractReading | undefined): HeldContract[] {
  const held = logContracts(raw);
  if (!tracked) return held;
  const same = held.find((c) => c.definitionId !== undefined && c.definitionId === tracked.id) ?? held.find((c) => c.title === tracked.title);
  const own: HeldContract = {
    id: same?.id,
    definitionId: tracked.id,
    title: tracked.title || (same?.title ?? ""),
    objectives: tracked.objective ? [tracked.objective] : (same?.objectives ?? []),
    done: tracked.total > 0 ? tracked.done : (same?.done ?? 0),
    total: tracked.total || (same?.total ?? 0),
    tracked: true,
  };
  return [own, ...held.filter((c) => c !== same)];
}

/** ms: a time from here on is a date (1973 and later); a smaller one is counted from when the game started. */
const DATES_FROM = 1e11;
/** Longer than any contract runs, seconds: more means the two clocks don't belong together. */
const LONGEST = 30 * 24 * 3600;

/**
 * Seconds until `endsAt`, or undefined when it has passed or can't be told. The game doesn't document
 * its clock, and its other "unix_ms" time (the frame header's) isn't a date but runs from the game's
 * start: a date is held against `now` (this device), anything smaller against `gameTime` (the header's).
 */
export function timeLeft(endsAt: number | undefined, now: number, gameTime: number | undefined): number | undefined {
  if (endsAt === undefined) return undefined;
  const clock = endsAt >= DATES_FROM ? now : gameTime;
  if (clock === undefined) return undefined;
  const left = (endsAt - clock) / 1000;
  return left > 0 && left <= LONGEST ? left : undefined;
}
