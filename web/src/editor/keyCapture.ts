import type { KeyCombo, Modifier } from "../layout/types";
import { isRawKey, RAW_SCAN_CODES, rawKeyLabel, rawKeyName } from "./scanCodes";

// "Record key": a key pressed on this keyboard to the Star Citizen key names layouts use
// (server/src/ScDataTunnel.Core/Input/KeyNames.cs). KeyboardEvent.code is the physical key, like a
// scan code, so the keyboard's language doesn't matter. Keys without a Star Citizen name here are
// recorded by scan code (scanCodes.ts), so any key the keyboard has can still be sent.

const NAMED: Record<string, string> = {
  Escape: "escape",
  Backspace: "backspace",
  Tab: "tab",
  Enter: "enter",
  Space: "space",
  CapsLock: "capslock",
  ScrollLock: "scrolllock",
  PrintScreen: "print",
  Insert: "insert",
  Delete: "delete",
  Home: "home",
  End: "end",
  PageUp: "pgup",
  PageDown: "pgdn",
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Minus: "minus",
  Equal: "equals",
  BracketLeft: "lbracket",
  BracketRight: "rbracket",
  Semicolon: "semicolon",
  Quote: "apostrophe",
  Backquote: "grave",
  Backslash: "backslash",
  Comma: "comma",
  Period: "period",
  Slash: "slash",
  // The extra ISO key left of Z (í on Hungarian keyboards).
  IntlBackslash: "oem_102",
  NumpadAdd: "np_add",
  NumpadSubtract: "np_subtract",
  NumpadMultiply: "np_multiply",
  NumpadDivide: "np_divide",
  NumpadDecimal: "np_period",
  NumpadEnter: "np_enter",
  NumLock: "numlock",
};

const MODIFIERS: Record<string, Modifier> = {
  ControlLeft: "lctrl",
  ControlRight: "rctrl",
  AltLeft: "lalt",
  AltRight: "ralt",
  ShiftLeft: "lshift",
  ShiftRight: "rshift",
};

/** The modifier a physical key is (own properties only: `code` comes from the keyboard event). */
function modifierOf(code: string): Modifier | undefined {
  return Object.hasOwn(MODIFIERS, code) ? MODIFIERS[code] : undefined;
}

/** The order modifiers are listed in, matching the editor's toggles. */
export const MODIFIER_ORDER: readonly Modifier[] = ["lctrl", "rctrl", "lalt", "ralt", "lshift", "rshift"];

/** At most this many modifiers in a combo (server: InputActions.cs). */
export const MAX_MODIFIERS = 3;

/** The Star Citizen name of a physical key (`KeyboardEvent.code`), else its raw scan code name (`sc_73`), or undefined for keys that can't be sent. */
export function keyNameOf(code: string): string | undefined {
  const modifier = modifierOf(code);
  if (modifier) return modifier;
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1].toLowerCase();
  m = /^Digit([0-9])$/.exec(code);
  if (m) return m[1];
  m = /^Numpad([0-9])$/.exec(code);
  if (m) return `np_${m[1]}`;
  m = /^F([1-9]|1[0-9]|2[0-4])$/.exec(code);
  if (m) return `f${m[1]}`;
  if (Object.hasOwn(NAMED, code)) return NAMED[code];
  if (Object.hasOwn(RAW_SCAN_CODES, code)) return rawKeyName(RAW_SCAN_CODES[code]);
  return undefined;
}

export function isModifierCode(code: string): boolean {
  return modifierOf(code) !== undefined;
}

/**
 * On Windows, AltGr arrives as a ControlLeft the system makes up, then AltRight, at the same moment.
 * A ControlLeft this close before AltRight is that made-up one, not a key the user pressed.
 */
const ALTGR_MS = 20;

/** Recording state: the modifiers held so far. */
export interface Recording {
  held: Modifier[];
  /** When `lctrl` went down (an event timestamp), to tell AltGr's made-up Ctrl from a real one. */
  lctrlAt?: number;
}

export type RecordStep =
  | { recording: Recording }
  /** A key was pressed (with the modifiers held), or a modifier was pressed and released on its own. */
  | { combo: KeyCombo }
  /** A key that can't be sent (no scan code known for it): recording goes on. */
  | { recording: Recording; unsupported: string };

/**
 * One key event while recording. Modifiers are collected while held; the first other key finishes
 * the combo. A modifier released with no other key pressed is the combo itself (e.g. just `lalt`).
 * `time` is the event's timestamp (ms), used to see through AltGr's extra Ctrl.
 */
export function recordKey(state: Recording, type: "down" | "up", code: string, time = 0): RecordStep {
  const modifier = modifierOf(code);
  if (modifier) {
    if (type === "down") {
      if (state.held.includes(modifier)) return { recording: state };
      if (modifier === "ralt" && state.held.includes("lctrl") && state.lctrlAt !== undefined && time - state.lctrlAt <= ALTGR_MS) {
        return { recording: { held: [...state.held.filter((m) => m !== "lctrl"), "ralt"] } };
      }
      return { recording: { ...state, held: [...state.held, modifier], ...(modifier === "lctrl" ? { lctrlAt: time } : {}) } };
    }
    if (state.held.includes(modifier)) {
      const others = state.held.filter((m) => m !== modifier);
      return { combo: { modifiers: sortModifiers(others).slice(0, MAX_MODIFIERS), key: modifier } };
    }
    return { recording: state };
  }
  if (type === "up") return { recording: state };
  const key = keyNameOf(code);
  if (!key) return { recording: state, unsupported: code };
  return { combo: { modifiers: sortModifiers(state.held).slice(0, MAX_MODIFIERS), key } };
}

/** Key names in groups for a picker: letters, digits, F keys, numpad, modifiers, the rest. */
export function groupKeys(keys: readonly string[]): Array<{ label: string; keys: string[] }> {
  const groups: Array<{ label: string; test: (k: string) => boolean; keys: string[] }> = [
    { label: "Letters", test: (k) => /^[a-z]$/.test(k), keys: [] },
    { label: "Digits", test: (k) => /^[0-9]$/.test(k), keys: [] },
    { label: "Function keys", test: (k) => /^f\d+$/.test(k), keys: [] },
    { label: "Numpad", test: (k) => k.startsWith("np_") || k === "numlock", keys: [] },
    { label: "Modifiers", test: (k) => (MODIFIER_ORDER as readonly string[]).includes(k), keys: [] },
    { label: "Other", test: () => true, keys: [] },
  ];
  for (const key of keys) groups.find((g) => g.test(key))!.keys.push(key);
  const natural = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });
  return groups.filter((g) => g.keys.length > 0).map(({ label, keys: list }) => ({ label, keys: list.sort(natural) }));
}

export function sortModifiers(modifiers: readonly Modifier[]): Modifier[] {
  return MODIFIER_ORDER.filter((m) => modifiers.includes(m));
}

/** How a key name reads: the physical key for a raw one ("ContextMenu", else "Key E0 5D"), else the name. */
export function keyLabel(name: string): string {
  if (isRawKey(name)) {
    const known = rawKeyLabel(name);
    if (known) return known;
    const hex = name.slice(3).toUpperCase();
    return `Key ${hex.length === 4 ? `${hex.slice(0, 2)} ${hex.slice(2)}` : hex}`;
  }
  return name;
}

/** A combo as the game's keybind menu shows it: "LAlt + C". */
export function formatCombo(combo: KeyCombo | undefined): string {
  if (!combo || !combo.key) return "—";
  const label = (name: string) =>
    name.length === 1
      ? name.toUpperCase()
      : isRawKey(name)
        ? keyLabel(name)
        : name.replace(/^([lr])(ctrl|alt|shift)$/, (_, side: string, mod: string) => `${side.toUpperCase()}${mod[0].toUpperCase()}${mod.slice(1)}`);
  return [...sortModifiers(combo.modifiers), combo.key].map(label).join(" + ");
}
