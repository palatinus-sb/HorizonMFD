import { formatValue } from "./format";
import type { DataBinding } from "./types";
import { readValue, type ValueContext } from "./values";

const PLACEHOLDER = /\{([A-Za-z0-9_.]+)(?::(\d+))?\}/g;

/**
 * Fills text placeholders (docs/PLAN.md 2.5.2): `{value}` is the widget's own binding (with its
 * format), `{section.path}` any other field, and `:N` sets the decimals, e.g. `QT {value:0}` or
 * `{vehicle.state.flight.instruments.quantum_fuel:2}`. Missing values render as `—`.
 */
export function renderTemplate(text: string, ctx: ValueContext, binding?: DataBinding): string {
  return text.replace(PLACEHOLDER, (match, name: string, digits: string | undefined) => {
    const decimals = digits === undefined ? undefined : Number(digits);
    if (name === "value") {
      if (!binding) return match;
      return formatValue(readValue(ctx, binding).value, binding.format, decimals);
    }
    const dot = name.indexOf(".");
    if (dot <= 0) return match;
    const read = readValue(ctx, { section: name.slice(0, dot), path: name.slice(dot + 1) });
    return formatValue(read.value, {}, decimals);
  });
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
