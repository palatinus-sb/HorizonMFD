import { formatValue } from "./format";
import type { DataBinding, NamedValue } from "./types";
import { readValue, type ValueContext } from "./values";

const PLACEHOLDER = /\{([A-Za-z0-9_.]+)(?::(\d+))?\}/g;

/** What a named value may be called: a letter, then letters, digits and _. */
export const NAMED_VALUE_NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

/** The name `{value}` already has: the widget's own binding. */
export const RESERVED_NAME = "value";

/**
 * Fills text placeholders: `{value}` is the widget's own binding (with its format), `{name}` a named
 * value (ctx.values, with its format), `{section.path}` any other field, and `:N` sets the decimals,
 * e.g. `QT {value:0}`, `{fuel:1}` or `{vehicle.state.flight.instruments.quantum_fuel:2}`. Missing values
 * render as `—`; an unknown name stays as typed. `upper` writes it in capitals, except the values' units
 * (formatValue): use it instead of CSS `text-transform`, which can't tell them apart.
 */
export function renderTemplate(text: string, ctx: ValueContext, binding?: DataBinding, upper = false): string {
  const fill = (match: string, name: string, digits: string | undefined) => {
    const decimals = digits === undefined ? undefined : Number(digits);
    if (name === RESERVED_NAME) {
      if (!binding) return match;
      return formatValue(readValue(ctx, binding).value, binding.format, decimals, upper);
    }
    const dot = name.indexOf(".");
    if (dot < 0) {
      const named = findNamed(ctx.values, name);
      return named ? formatValue(readValue(ctx, named).value, named.format, decimals, upper) : match;
    }
    if (dot === 0) return match;
    const read = readValue(ctx, { section: name.slice(0, dot), path: name.slice(dot + 1) });
    return formatValue(read.value, {}, decimals, upper);
  };
  if (!upper) return text.replace(PLACEHOLDER, fill);
  let out = "";
  let from = 0;
  for (const m of text.matchAll(PLACEHOLDER)) {
    out += text.slice(from, m.index).toUpperCase() + fill(m[0], m[1], m[2]);
    from = m.index + m[0].length;
  }
  return out + text.slice(from).toUpperCase();
}

/** The value of that name: the last one wins (a widget's own after the layout's). */
function findNamed(values: readonly NamedValue[] | undefined, name: string): NamedValue | undefined {
  if (!values) return undefined;
  for (let i = values.length - 1; i >= 0; i--) if (values[i].name === name) return values[i];
  return undefined;
}

/** The values of `own` over those of `shared` with the same name (shadowed ones left out), shared first. */
export function mergeValues(shared: readonly NamedValue[] | undefined, own: readonly NamedValue[] | undefined): readonly NamedValue[] | undefined {
  if (!own?.length) return shared;
  if (!shared?.length) return own;
  const names = new Set(own.map((v) => v.name));
  return [...shared.filter((v) => !names.has(v.name)), ...own];
}

/** What is wrong with a value's name among `taken` (the other names), or null when it is fine. */
export function namedValueProblem(name: string, taken: readonly string[]): string | null {
  if (!NAMED_VALUE_NAME.test(name)) return "Start with a letter; then letters, digits and _ only.";
  if (name === RESERVED_NAME) return "{value} is the widget's own value: choose another name.";
  if (taken.includes(name)) return "Another value has this name.";
  return null;
}

/** A free name for a new value: `hint` (e.g. the field's name) when it can be one, else v1, v2… */
export function newValueName(taken: readonly string[], hint?: string): string {
  const cleaned = hint?.replace(/[^A-Za-z0-9_]/g, "_").replace(/^[^A-Za-z]+/, "");
  if (cleaned && namedValueProblem(cleaned, taken) === null) return cleaned;
  for (let i = 1; ; i++) if (!taken.includes(`v${i}`)) return `v${i}`;
}

/** `text` with the placeholders of `from` (`{from}`, `{from:N}`) renamed to `to`. */
export function renamePlaceholders(text: string, from: string, to: string): string {
  return text.replace(PLACEHOLDER, (match, name: string, digits: string | undefined) => (name === from ? `{${to}${digits === undefined ? "" : `:${digits}`}}` : match));
}

/** Whether the text has any placeholder. */
export function hasPlaceholders(text: string): boolean {
  PLACEHOLDER.lastIndex = 0;
  return PLACEHOLDER.test(text);
}

/** The placeholder that shows a field, e.g. `{vehicle.state.gear}`. */
export function placeholderFor(ref: { section: string; path: string }): string {
  return `{${ref.section}.${ref.path}}`;
}

/** `text` with `insert` put over the selection `start`–`end` (a caret when equal), and where the caret goes after it. */
export function insertAt(text: string, insert: string, start: number, end: number = start): { text: string; caret: number } {
  const from = Math.max(0, Math.min(start, end, text.length));
  const to = Math.max(from, Math.min(Math.max(start, end), text.length));
  return { text: text.slice(0, from) + insert + text.slice(to), caret: from + insert.length };
}
