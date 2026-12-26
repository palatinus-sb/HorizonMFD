import type { QuantumPhase, ValueRef } from "./types";
import { toNumber } from "./values";

// The quantum drive (vehicle › state.quantum_travel, VehicleQuantumTravel in
// proto/sc/game/telemetry/v1/types.proto). Its state arrives as an enum name, e.g.
// "QUANTUM_TRAVEL_STATE_ALIGNING"; spool and calibration are 0–1.

export interface QuantumReading {
  phase: QuantumPhase;
  /** 0–1. */
  spool: number;
  /** 0–1. */
  calibration: number;
  /** Seconds to arrival, while traveling. */
  eta?: number;
  /** Metres left, while traveling. */
  distance?: number;
  destination?: string;
}

/** The drive's state as the game sends it; idle and aligning are split further by the ratios. */
type DriveState = "off" | "idle" | "aligning" | "traveling" | "cooldown";

const BY_SUFFIX: [suffix: string, state: DriveState][] = [
  ["_OFF", "off"],
  ["_IDLE", "idle"],
  ["_ALIGNING", "aligning"],
  ["_TRAVELING", "traveling"],
  ["_COOLDOWN", "cooldown"],
];

/** The enum's numbers, should a decoder send them instead of names. */
const BY_NUMBER: Record<number, DriveState> = { 1: "off", 2: "idle", 3: "aligning", 4: "traveling", 5: "cooldown" };

/** Spool and calibration at least this count as done (floats rarely reach 1 exactly). */
const DONE = 0.999;

function stateOf(state: unknown): DriveState {
  if (typeof state === "string") return BY_SUFFIX.find(([suffix]) => state.endsWith(suffix))?.[1] ?? "off";
  if (typeof state === "number") return BY_NUMBER[state] ?? "off";
  return "off";
}

/**
 * What an idle or aligning drive is doing: spooling up, online (spooled, nothing to calibrate on),
 * calibrating on a target, or ready to jump. Idle with nothing spooled is standby.
 */
function phaseOf(state: DriveState, spool: number, calibration: number): QuantumPhase {
  if (state !== "idle" && state !== "aligning") return state;
  const aligning = state === "aligning";
  if (spool < DONE) return spool > 0 || aligning ? "spooling" : "idle";
  if (calibration < DONE) return calibration > 0 || aligning ? "calibrating" : "online";
  return "ready";
}

const ratio = (value: unknown) => Math.min(1, Math.max(0, toNumber(value) ?? 0));

/**
 * Whether a master mode (VehicleMasterModeState next to the quantum message) rules out quantum
 * travel: SCM or stealth. Unknown or missing doesn't.
 */
function masterModeBlocks(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const mode = (raw as Record<string, unknown>).mode;
  if (typeof mode === "string") return mode.endsWith("_SCM") || mode.endsWith("_STEALTH");
  return mode === 2 || mode === 3;
}

/**
 * What the drive is doing, or undefined without a quantum travel message (e.g. on foot). An idle or
 * aligning drive is off while the master mode (`masterMode`, the VehicleMasterModeState) is SCM or stealth.
 */
export function quantumOf(raw: unknown, masterMode?: unknown): QuantumReading | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const q = raw as Record<string, unknown>;
  const spool = ratio(q.spool_ratio);
  const calibration = ratio(q.calibration_ratio);
  let state = stateOf(q.state);
  if ((state === "idle" || state === "aligning") && masterModeBlocks(masterMode)) state = "off";
  const phase = phaseOf(state, spool, calibration);
  const destination = q.destination && typeof q.destination === "object" ? (q.destination as Record<string, unknown>).display_name : undefined;
  return {
    phase,
    spool,
    calibration,
    eta: toNumber(q.eta_seconds),
    distance: toNumber(q.remaining_distance_m),
    destination: typeof destination === "string" && destination !== "" ? destination : undefined,
  };
}

/** A jump under way: the most distance left seen since it began, and where it goes. */
export interface Jump {
  start: number;
  destination?: string;
}

/**
 * The jump the drive is on, from what's remembered of it and the distance left now. Another
 * destination, or more distance left than it began with, is a new jump. The same object while nothing changes.
 */
export function jumpOf(known: Jump | undefined, distance: number, destination: string | undefined): Jump {
  if (!known || distance > known.start) return { start: distance, destination };
  if (destination === undefined || destination === known.destination) return known;
  return { start: known.destination === undefined ? known.start : distance, destination };
}

/** The master mode next to a quantum travel message: vehicle › state.quantum_travel → state.master_mode. */
export function masterModeOf(source: ValueRef): ValueRef {
  const parent = messageOf(source).path;
  return { ...source, path: parent ? `${parent}.master_mode` : "master_mode" };
}

/** The message a picked field belongs to: its state field is picked, the widget reads the message around it. */
export function messageOf(ref: ValueRef): ValueRef {
  const dot = ref.path.lastIndexOf(".");
  return { ...ref, path: dot < 0 ? "" : ref.path.slice(0, dot) };
}
