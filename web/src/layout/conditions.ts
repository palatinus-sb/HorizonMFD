import type { ColorRule, CompareOp, Condition } from "./types";
import { readValue, toNumber, type ValueContext } from "./values";

/** What `truthy` conditions and an indicator's lamp count as on. */
export function truthy(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "string") return value !== "" && value !== "false" && value !== "0";
  return Boolean(value);
}

function compare(left: unknown, op: CompareOp, right: string | number | boolean): boolean {
  // Numbers compare as numbers (int64 values may arrive as strings); everything else, enums
  // included, by its string form.
  const a = toNumber(left);
  const b = typeof right === "boolean" ? undefined : toNumber(right);
  if (a !== undefined && b !== undefined && typeof left !== "boolean") {
    switch (op) {
      case "==": return a === b;
      case "!=": return a !== b;
      case ">": return a > b;
      case ">=": return a >= b;
      case "<": return a < b;
      case "<=": return a <= b;
    }
  }
  const sa = String(left);
  const sb = String(right);
  switch (op) {
    case "==": return sa === sb;
    case "!=": return sa !== sb;
    default: return false;
  }
}

/**
 * Evaluates a condition against live telemetry. A missing value makes every comparison (and
 * `truthy`/`falsy`) false. Values are never stale for now (values.ts, readValue), so the `stale`
 * operator never matches; layouts that use it keep working, just without that state.
 */
export function evaluate(condition: Condition, ctx: ValueContext): boolean {
  if ("all" in condition) return condition.all.every((c) => evaluate(c, ctx));
  if ("any" in condition) return condition.any.some((c) => evaluate(c, ctx));
  if ("not" in condition) return !evaluate(condition.not, ctx);

  if (condition.op === "stale") return false;
  const read = readValue(ctx, condition.ref);
  if (read.missing) return false;
  if (condition.op === "truthy") return truthy(read.value);
  if (condition.op === "falsy") return !truthy(read.value);
  if (!("value" in condition)) return false;
  return compare(read.value, condition.op, condition.value);
}

/** The color of the first rule whose condition matches (rules without one never do), else undefined. */
export function ruleColor(rules: readonly ColorRule[] | undefined, ctx: ValueContext): string | undefined {
  return rules?.find((rule) => rule.when !== undefined && evaluate(rule.when, ctx))?.color;
}
