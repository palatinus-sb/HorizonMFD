import { isCondition } from "./conditions";
import type { ActionConfirm, InputAction, KeyCombo, SequenceStep } from "./types";

// Checks for parts of a hand-written (or pasted, or imported) layout, for normalize.ts. Each takes
// anything and returns something the viewer and editor can use.

type Obj = Record<string, unknown>;

const isObject = (value: unknown): value is Obj => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * `value` with every part that is missing or of another type than in `example` taken from it; what
 * the example doesn't have stays as it is. An example list of one item stands for any number like
 * it; a longer one for exactly that many. The same object when nothing had to change.
 */
export function fillShape(value: unknown, example: unknown): unknown {
  if (Array.isArray(example)) {
    if (!Array.isArray(value)) return example;
    const filled = example.length === 1 ? value.map((item) => fillShape(item, example[0])) : example.map((e, i) => fillShape(value[i], e));
    return filled.length === value.length && filled.every((item, i) => item === value[i]) ? value : filled;
  }
  if (isObject(example)) {
    if (!isObject(value)) return example;
    let result = value;
    for (const [key, e] of Object.entries(example)) {
      const filled = fillShape(result[key], e);
      if (filled !== result[key]) result = { ...result, [key]: filled };
    }
    return result;
  }
  return typeof value === typeof example ? value : example;
}

function comboOf(raw: unknown): KeyCombo | null {
  if (!isObject(raw) || typeof raw.key !== "string") return null;
  const modifiers = raw.modifiers ?? [];
  if (!Array.isArray(modifiers) || !modifiers.every((m) => typeof m === "string")) return null;
  return { modifiers: modifiers as KeyCombo["modifiers"], key: raw.key };
}

const isOptionalNumber = (value: unknown) => value === undefined || typeof value === "number";

function isConfirm(raw: unknown): raw is ActionConfirm {
  return isObject(raw) && (raw.mode === "hold" || raw.mode === "tap") && isOptionalNumber(raw.ms);
}

function completeStep(raw: unknown): SequenceStep | null {
  if (!isObject(raw)) return null;
  const delayMs = typeof raw.delayMs === "number" ? raw.delayMs : 0;
  if (raw.action !== undefined) {
    if (typeof raw.action !== "string" || raw.keys !== undefined || !isOptionalNumber(raw.holdMs)) return null;
    return { action: raw.action, ...(raw.holdMs !== undefined && { holdMs: raw.holdMs }), delayMs };
  }
  const keys = comboOf(raw.keys);
  return keys && { keys, delayMs };
}

/** A button's action with its lists and times filled in, or null when it isn't one. What it sends is checked on the PC. */
export function completeAction(raw: unknown): InputAction | null {
  if (!isObject(raw)) return null;
  switch (raw.kind) {
    case "tap":
    case "hold": {
      const keys = comboOf(raw.keys);
      return keys && ({ ...raw, keys } as InputAction);
    }
    case "longPress": {
      const tap = comboOf(raw.tap);
      const long = comboOf(raw.long);
      return tap && long && ({ ...raw, tap, long, thresholdMs: typeof raw.thresholdMs === "number" ? raw.thresholdMs : 500 } as InputAction);
    }
    case "sequence": {
      if (!Array.isArray(raw.steps)) return null;
      const steps = raw.steps.map(completeStep);
      return steps.every((step) => step !== null) ? ({ ...raw, steps } as InputAction) : null;
    }
    case "scAction":
      // Not repaired: a guard that can't be read mustn't turn into a button without one.
      if (raw.confirm !== undefined && !isConfirm(raw.confirm)) return null;
      // Nor may one that switches off turn into one that only switches on.
      if (raw.offAction !== undefined && typeof raw.offAction !== "string") return null;
      if (raw.onWhen !== undefined && !isCondition(raw.onWhen)) return null;
      return typeof raw.action === "string" && isOptionalNumber(raw.holdMs) ? (raw as InputAction) : null;
    default:
      return null;
  }
}

/** The names conditions have in widgets, at any depth. A toggle's `processing` is one too (other kinds have a look there). */
const CONDITION_KEYS: ReadonlySet<string> = new Set(["hiddenWhen", "dimmedWhen", "when", "litWhen", "blinkWhen", "lit", "on"]);

/** Not looked into: the names inside are values from the game or the user's own (`enumLabels: { on: "ON" }`). */
const OPAQUE_KEYS: ReadonlySet<string> = new Set(["position", "font", "namedValues", "format", "phaseLabels"]);

/**
 * A widget without the conditions and actions that aren't ones; `dropped` gets where they were
 * (`active.when`). A condition is used on every frame, so a broken one can't be left in.
 */
export function dropBroken<T extends object>(widget: T, dropped: string[]): T {
  const isToggle = (widget as { kind?: unknown }).kind === "toggle";
  const walk = (value: unknown, path: string): unknown => {
    if (Array.isArray(value)) {
      const items = value.map((item, i) => walk(item, `${path}${i}.`));
      return items.every((item, i) => item === value[i]) ? value : items;
    }
    if (!isObject(value)) return value;
    let result = value;
    const drop = (key: string) => {
      dropped.push(path + key);
      const { [key]: _, ...rest } = result;
      result = rest;
    };
    for (const [key, part] of Object.entries(value)) {
      if (part === undefined || OPAQUE_KEYS.has(key)) continue;
      if (CONDITION_KEYS.has(key) || (isToggle && path === "" && key === "processing")) {
        if (!isCondition(part)) drop(key);
      } else if (key === "action") {
        const action = completeAction(part);
        if (action) result = { ...result, [key]: action };
        else drop(key);
      } else {
        const next = walk(part, `${path}${key}.`);
        if (next !== part) result = { ...result, [key]: next };
      }
    }
    return result;
  };
  return walk(widget, "") as T;
}
