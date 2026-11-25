import type { ValueFormat } from "./types";
import { toNumber } from "./values";

/** Shown for a missing or stale value. */
export const NO_VALUE = "—";

/** Units written without a space before them. */
const TIGHT_UNITS = ["%", "°", "°C", "°F", "″", "′"];

export function withUnit(text: string, unit: string | undefined): string {
  if (!unit) return text;
  return TIGHT_UNITS.includes(unit) ? `${text}${unit}` : `${text} ${unit}`;
}

/**
 * Formats a telemetry value for display: enum labels, then scale, decimals and unit for numbers.
 * `decimals` overrides the format's own (template placeholders such as `{value:0}`).
 */
export function formatValue(value: unknown, format: ValueFormat = {}, decimals?: number): string {
  if (value === undefined || value === null) return NO_VALUE;
  if (typeof value === "string" && format.enumLabels && value in format.enumLabels) {
    return format.enumLabels[value];
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  const n = typeof value === "number" || (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value)) ? toNumber(value) : undefined;
  if (n !== undefined) {
    const scaled = n * (format.scale ?? 1);
    const places = decimals ?? format.decimals;
    const text = places === undefined ? String(Number(scaled.toPrecision(12))) : scaled.toFixed(places);
    return withUnit(text, format.unit);
  }
  if (typeof value === "object") return NO_VALUE;
  return String(value);
}
