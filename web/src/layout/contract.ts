import { toNumber } from "./values";

// The contract the player tracks (actor › state.tracked_contract.details, ContractDetails in
// proto/sc/game/telemetry/v1/types.proto). The game sends no other contracts.

export interface ContractReading {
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
    title: title ?? "",
    giver: text(c.giver_name),
    objective,
    done: Math.min(count(c.objectives_completed), total),
    total,
    endsAt: toNumber(c.ends_at_unix_ms),
  };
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
