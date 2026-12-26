import type { ValueFormat } from "./types";
import { toNumber } from "./values";

/** What toFixed takes: more (or a negative number) throws. */
const MAX_DECIMALS = 100;

/** A number with so many decimals (0–100), without a minus when it rounds to 0. */
function fixed(n: number, decimals: number): string {
  const text = n.toFixed(Math.min(MAX_DECIMALS, Math.max(0, Math.trunc(decimals))));
  return Number(text) === 0 && text.startsWith("-") ? text.slice(1) : text;
}

/** Shown for a missing value. */
export const NO_VALUE = "—";

/**
 * Formats a telemetry value for display: enum (and yes/no) labels, then scale, decimals and unit for numbers.
 * Numbers outside `showMin`–`showMax` (by size with `showAbsolute`) show as missing. `decimals` overrides the format's own
 * (template placeholders such as `{value:0}`). Missing values show as `missingText`, else —. The unit goes
 * right after the number exactly as typed: a space before it is part of the unit. `upper` is for widgets
 * that write in capitals: everything but the unit, whose case has a meaning (m and M, g and G).
 */
export function formatValue(value: unknown, format: ValueFormat = {}, decimals?: number, upper = false): string {
  const cased = (text: string) => (upper ? text.toUpperCase() : text);
  const missing = cased(format.missingText ?? NO_VALUE);
  if (value === undefined || value === null) return missing;
  if (typeof value === "string" && format.enumLabels && Object.hasOwn(format.enumLabels, value)) {
    return cased(format.enumLabels[value]);
  }
  if (typeof value === "boolean") return cased(format.enumLabels?.[String(value)] ?? (value ? "Yes" : "No"));
  const n = typeof value === "number" || (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value)) ? toNumber(value) : undefined;
  if (n !== undefined) {
    const limited = format.showAbsolute ? Math.abs(n) : n;
    if ((format.showMin !== undefined && limited < format.showMin) || (format.showMax !== undefined && limited > format.showMax)) return missing;
    const scaled = n * (format.scale ?? 1);
    const places = decimals ?? format.decimals;
    const text = typeof places === "number" && !Number.isNaN(places) ? fixed(scaled, places) : String(Number(scaled.toPrecision(12)));
    return text + (format.unit ?? "");
  }
  if (typeof value === "object") return missing;
  return cased(String(value));
}

/** A time left as m:ss, or h:mm:ss from an hour; — when missing or negative. */
export function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return NO_VALUE;
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

const DISTANCE_UNITS: [size: number, unit: string][] = [
  [1e9, "Gm"],
  [1e6, "Mm"],
  [1e3, "km"],
  [1, "m"],
];

/** A distance in metres in the largest unit it fills (m, km, Mm, Gm), with about 3 significant digits. */
export function formatDistance(metres: number | undefined): string {
  if (metres === undefined || !Number.isFinite(metres) || metres < 0) return NO_VALUE;
  // Rounded first, so 999.9 km is 1.00 Mm rather than 1000 km.
  const rounded = metres < 999.5 ? Math.round(metres) : Number(metres.toPrecision(3));
  const [size, unit] = DISTANCE_UNITS.find(([size]) => rounded >= size) ?? DISTANCE_UNITS[DISTANCE_UNITS.length - 1];
  const scaled = rounded / size;
  const decimals = unit === "m" || scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
  return `${scaled.toFixed(decimals)}${unit}`;
}
