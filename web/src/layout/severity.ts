import type { Thresholds } from "./types";

// How bad a reading is (the indicators' looks): a caution (amber), a warning (red) or critical (a
// red plate), by being below or above each level's threshold.

export type Severity = "normal" | "caution" | "warning" | "critical";

const outside = (value: number, below: number | undefined, above: number | undefined) => (below !== undefined && value < below) || (above !== undefined && value > above);

/** A number's severity: the worst level whose limits it's past; a missing number is normal. */
export function severityOf(value: number | undefined, t: Thresholds): Severity {
  if (value === undefined) return "normal";
  if (outside(value, t.criticalBelow, t.criticalAbove)) return "critical";
  if (outside(value, t.warningBelow, t.warningAbove)) return "warning";
  if (outside(value, t.cautionBelow, t.cautionAbove)) return "caution";
  return "normal";
}
