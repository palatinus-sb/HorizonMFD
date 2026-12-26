import { formatValue } from "../layout/format";
import { fraction, zoneColor } from "../layout/range";
import type { DataBinding } from "../layout/types";
import { readValue, toNumber, type ValueContext } from "../layout/values";

export interface BoundValue {
  /** The raw value, undefined when missing. */
  raw: unknown;
  /** Formatted with the binding's format; `—` when missing. */
  text: string;
  /** 0–1 for bindings with a range. */
  fraction?: number;
  /** The zone color for the value, if any. */
  zoneColor?: string;
}

/** What a widget's value reads now. Undefined without a binding. `upper`: in capitals, but for the unit (formatValue). */
export function boundValue(binding: DataBinding | undefined, ctx: ValueContext, upper = false): BoundValue | undefined {
  if (!binding) return undefined;
  const raw = readValue(ctx, binding).value;
  return {
    raw,
    text: formatValue(raw, binding.format, undefined, upper),
    fraction: binding.range ? fraction(binding, ctx) : undefined,
    zoneColor: zoneColor(binding.zones, toNumber(raw)),
  };
}
