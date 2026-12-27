import { actionLabel, defaultConfirm, gameActionsOf, isRiskyAction } from "../layout/gameAction";
import type { InputAction, KeyCombo, Layout, SequenceStep } from "../layout/types";
import { widgetActions } from "../widgets/registry";
import { formatCombo, MAX_MODIFIERS } from "./keyCapture";
import { isRawKey } from "./scanCodes";

// The limits the PC applies to an action when it is pressed (server/src/HorizonMFD.Core/Input/
// InputActions.cs, InputLimits), checked while editing so a button doesn't fail only in use.

export const LIMITS = {
  minHoldMs: 40,
  maxTapMs: 5000,
  minThresholdMs: 100,
  maxThresholdMs: 5000,
  maxSequenceSteps: 32,
  maxStepDelayMs: 10_000,
  minActionHoldMs: 1,
  maxActionHoldMs: 5000,
  minConfirmMs: 300,
  maxConfirmMs: 10_000,
} as const;

export type ActionKind = InputAction["kind"];

export const ACTION_KINDS: ReadonlyArray<{ kind: ActionKind; label: string }> = [
  { kind: "tap", label: "Tap a key" },
  { kind: "hold", label: "Hold a key while pressed" },
  { kind: "longPress", label: "Tap or long press" },
  { kind: "sequence", label: "Sequence" },
  { kind: "scAction", label: "Star Citizen action" },
];

export const EMPTY_COMBO: KeyCombo = { modifiers: [], key: "" };

/** A fresh action of a kind, keeping the keys of the one it replaces where it can. */
export function actionOfKind(kind: ActionKind, previous?: InputAction): InputAction {
  const keys = previous ? firstCombo(previous) : EMPTY_COMBO;
  switch (kind) {
    case "tap":
      return { kind, keys };
    case "hold":
      return { kind, keys };
    case "longPress":
      return { kind, tap: keys, long: EMPTY_COMBO, thresholdMs: 500 };
    case "sequence":
      return { kind, steps: [previous?.kind === "scAction" ? { action: previous.action, delayMs: 0 } : { keys, delayMs: 0 }] };
    case "scAction": {
      const action = gameActionsOf(previous)[0] ?? "";
      const confirm = defaultConfirm(action);
      return { kind, action, ...(confirm && { confirm }) };
    }
  }
}

function firstCombo(action: InputAction): KeyCombo {
  switch (action.kind) {
    case "tap":
    case "hold":
      return action.keys;
    case "longPress":
      return action.tap;
    case "sequence":
      return action.steps.flatMap((s) => ("keys" in s ? [s.keys] : []))[0] ?? EMPTY_COMBO;
    case "scAction":
      return EMPTY_COMBO;
  }
}

/** Every combo an action can send. Imported files may have left parts out. */
function combosOf(action: InputAction): KeyCombo[] {
  const combos = (() => {
    switch (action.kind) {
      case "tap":
      case "hold":
        return [action.keys];
      case "longPress":
        return [action.tap, action.long];
      case "sequence":
        return Array.isArray(action.steps) ? action.steps.flatMap((s) => ("keys" in s ? [s.keys] : [])) : [];
      default:
        return [];
    }
  })();
  return combos.filter((c) => typeof c?.key === "string" && c.key !== "").map((c) => ({ ...c, modifiers: Array.isArray(c.modifiers) ? c.modifiers : [] }));
}

/** The keys a layout's buttons send, each once, as shown to the user ("LAlt + C"). */
export function layoutKeys(layout: Layout): string[] {
  const combos = layout.pages.flatMap((p) => p.widgets.flatMap((w) => widgetActions(w).flatMap(combosOf)));
  return [...new Set(combos.map(formatCombo))];
}

/** The game actions a layout's buttons trigger, each once, in words; the ones that can't be undone are marked and come first. */
export function layoutGameActions(layout: Layout): string[] {
  const names = layout.pages.flatMap((p) => p.widgets.flatMap((w) => widgetActions(w).flatMap(gameActionsOf))).filter(Boolean);
  const each = [...new Set(names)];
  return [...each.filter(isRiskyAction).map((name) => `${actionLabel(name)} (can't be undone)`), ...each.filter((name) => !isRiskyAction(name)).map(actionLabel)];
}

function comboProblems(combo: KeyCombo, label: string, keys: ReadonlySet<string> | null): string[] {
  const problems: string[] = [];
  if (!combo.key) problems.push(`${label}: no key is set.`);
  else if (keys && !keys.has(combo.key) && !isRawKey(combo.key)) problems.push(`${label}: unknown key "${combo.key}".`);
  if (combo.modifiers.length > MAX_MODIFIERS) problems.push(`${label}: at most ${MAX_MODIFIERS} modifiers.`);
  return problems;
}

function between(value: number | undefined, min: number, max: number, label: string): string[] {
  if (value === undefined) return [];
  return Number.isInteger(value) && value >= min && value <= max ? [] : [`${label} must be between ${min} and ${max} ms.`];
}

function gameActionProblems(name: string, holdMs: number | undefined): string[] {
  return [
    ...(/^[A-Za-z0-9_]{1,64}$/.test(name) ? [] : [name ? `"${name}" isn't a Star Citizen action.` : "No action is chosen."]),
    ...between(holdMs, LIMITS.minActionHoldMs, LIMITS.maxActionHoldMs, "Held for"),
  ];
}

function stepProblems(step: SequenceStep, label: string, keys: ReadonlySet<string> | null): string[] {
  return "keys" in step ? comboProblems(step.keys, label, keys) : gameActionProblems(step.action, step.holdMs).map((p) => `${label}: ${p}`);
}

/**
 * What would make the PC refuse this action, or leave it half set. `keys`: the key names it knows
 * (GET /input/keys), or null while they load. `hasState`: whether the button has a lit state of its own.
 */
export function actionProblems(action: InputAction, keys: ReadonlySet<string> | null, hasState = false): string[] {
  switch (action.kind) {
    case "tap":
      return [...comboProblems(action.keys, "Key", keys), ...between(action.durationMs, 0, LIMITS.maxTapMs, "Duration")];
    case "hold":
      return comboProblems(action.keys, "Key", keys);
    case "longPress":
      return [
        ...comboProblems(action.tap, "Tap", keys),
        ...comboProblems(action.long, "Long press", keys),
        ...between(action.thresholdMs, LIMITS.minThresholdMs, LIMITS.maxThresholdMs, "Long press after"),
      ];
    case "sequence":
      if (action.steps.length === 0) return ["A sequence needs at least one step."];
      return [
        ...(action.steps.length > LIMITS.maxSequenceSteps ? [`At most ${LIMITS.maxSequenceSteps} steps.`] : []),
        ...action.steps.flatMap((s, i) => [
          ...stepProblems(s, `Step ${i + 1}`, keys),
          ...between(s.delayMs, 0, LIMITS.maxStepDelayMs, `Step ${i + 1} delay`),
        ]),
      ];
    case "scAction":
      return [
        ...gameActionProblems(action.action, action.holdMs),
        ...(action.offAction === undefined ? [] : gameActionProblems(action.offAction, undefined).map((p) => `While it's on: ${p}`)),
        ...(action.offAction === undefined || action.onWhen || hasState ? [] : ["Nothing says when it's on, so its other action is never sent."]),
        ...between(action.confirm?.ms, LIMITS.minConfirmMs, LIMITS.maxConfirmMs, "The time to confirm"),
      ];
  }
}
