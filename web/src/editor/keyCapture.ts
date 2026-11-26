import type { KeyCombo, Modifier } from "../layout/types";

// "Record key": a key pressed on this keyboard to the Star Citizen key names layouts use
// (server/src/ScDataTunnel.Core/Input/KeyNames.cs). KeyboardEvent.code is the physical key, like a
// scan code, so the keyboard's language doesn't matter.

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

/** The order modifiers are listed in, matching the editor's toggles. */
export const MODIFIER_ORDER: readonly Modifier[] = ["lctrl", "rctrl", "lalt", "ralt", "lshift", "rshift"];

/** At most this many modifiers in a combo (server: InputActions.cs). */
export const MAX_MODIFIERS = 3;

/** The Star Citizen name of a physical key (`KeyboardEvent.code`), or undefined for keys layouts can't use. */
export function keyNameOf(code: string): string | undefined {
  if (code in MODIFIERS) return MODIFIERS[code];
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1].toLowerCase();
  m = /^Digit([0-9])$/.exec(code);
  if (m) return m[1];
  m = /^Numpad([0-9])$/.exec(code);
  if (m) return `np_${m[1]}`;
  m = /^F([1-9]|1[0-9]|2[0-4])$/.exec(code);
  if (m) return `f${m[1]}`;
  return NAMED[code];
}

export function isModifierCode(code: string): boolean {
  return code in MODIFIERS;
}

/** Recording state: the modifiers held so far. */
export interface Recording {
  held: Modifier[];
}

export type RecordStep =
  | { recording: Recording }
  /** A key was pressed (with the modifiers held), or a modifier was pressed and released on its own. */
  | { combo: KeyCombo };

/**
 * One key event while recording. Modifiers are collected while held; the first other key finishes
 * the combo. A modifier released with no other key pressed is the combo itself (e.g. just `lalt`).
 */
export function recordKey(state: Recording, type: "down" | "up", code: string): RecordStep {
  const modifier = MODIFIERS[code];
  if (modifier) {
    if (type === "down") {
      if (state.held.includes(modifier)) return { recording: state };
      return { recording: { held: [...state.held, modifier] } };
    }
    if (state.held.includes(modifier)) {
      const others = state.held.filter((m) => m !== modifier);
      return { combo: { modifiers: sortModifiers(others).slice(0, MAX_MODIFIERS), key: modifier } };
    }
    return { recording: state };
  }
  if (type === "up") return { recording: state };
  const key = keyNameOf(code);
  if (!key) return { recording: state };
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

/** A combo as the game's keybind menu shows it: "LAlt + C". */
export function formatCombo(combo: KeyCombo | undefined): string {
  if (!combo || !combo.key) return "—";
  const label = (name: string) => (name.length === 1 ? name.toUpperCase() : name.replace(/^([lr])(ctrl|alt|shift)$/, (_, side: string, mod: string) => `${side.toUpperCase()}${mod[0].toUpperCase()}${mod.slice(1)}`));
  return [...sortModifiers(combo.modifiers), combo.key].map(label).join(" + ");
}
