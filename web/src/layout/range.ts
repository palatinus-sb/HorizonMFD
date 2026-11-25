import type { DataBinding, Zone } from "./types";
import { readValue, toNumber, type ValueContext } from "./values";

/** The binding's range bounds; `max` may be read from another field. Undefined when unusable. */
export function bounds(binding: DataBinding, ctx: ValueContext): { min: number; max: number } | undefined {
  if (!binding.range) return undefined;
  const { min } = binding.range;
  const max = typeof binding.range.max === "number" ? binding.range.max : toNumber(readValue(ctx, binding.range.max).value);
  if (max === undefined || !Number.isFinite(min) || max <= min) return undefined;
  return { min, max };
}

/** How full a bar or gauge is, 0–1, or undefined without a usable value or range. */
export function fraction(binding: DataBinding, ctx: ValueContext): number | undefined {
  const range = bounds(binding, ctx);
  const value = toNumber(readValue(ctx, binding).value);
  if (!range || value === undefined) return undefined;
  return Math.min(1, Math.max(0, (value - range.min) / (range.max - range.min)));
}

/** The color of the zone the raw value falls in (from inclusive, to exclusive; the top zone includes its end). */
export function zoneColor(zones: Zone[] | undefined, value: number | undefined): string | undefined {
  if (!zones || value === undefined) return undefined;
  const top = Math.max(...zones.map((z) => z.to));
  return zones.find((z) => value >= z.from && (value < z.to || (z.to === top && value === top)))?.color;
}
