import type { ValueFormat } from "./types";
import { toNumber } from "./values";

/** Shown for a missing value. */
export const NO_VALUE = "—";

/** Units written without a space before them. */
const TIGHT_UNITS = ["%", "°", "°C", "°F", "″", "′"];

export function withUnit(text: string, unit: string | undefined): string {
  if (!unit) return text;
  return TIGHT_UNITS.includes(unit) ? `${text}${unit}` : `${text} ${unit}`;
}

/**
 * Formats a telemetry value for display: enum labels, then scale, decimals and unit for numbers.
 * Numbers outside `showMin`–`showMax` (by size with `showAbsolute`) show as missing. `decimals` overrides the format's own
 * (template placeholders such as `{value:0}`). Missing values show as `missingText`, else —.
 */
export function formatValue(value: unknown, format: ValueFormat = {}, decimals?: number): string {
  const missing = format.missingText ?? NO_VALUE;
  if (value === undefined || value === null) return missing;
  if (typeof value === "string" && format.enumLabels && value in format.enumLabels) {
    return format.enumLabels[value];
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  const n = typeof value === "number" || (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value)) ? toNumber(value) : undefined;
  if (n !== undefined) {
    const limited = format.showAbsolute ? Math.abs(n) : n;
    if ((format.showMin !== undefined && limited < format.showMin) || (format.showMax !== undefined && limited > format.showMax)) return missing;
    const scaled = n * (format.scale ?? 1);
    const places = decimals ?? format.decimals;
    const text = places === undefined ? String(Number(scaled.toPrecision(12))) : scaled.toFixed(places);
    return withUnit(text, format.unit);
  }
  if (typeof value === "object") return missing;
  return String(value);
}
