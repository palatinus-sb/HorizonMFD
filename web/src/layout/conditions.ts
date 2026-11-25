import type { CompareOp, Condition } from "./types";
import { readValue, toNumber, type ValueContext } from "./values";

function truthy(value: unknown): boolean {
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
 * Evaluates a condition against live telemetry. A stale or missing value makes every comparison
 * (and `truthy`/`falsy`) false; only `stale` matches it.
 */
export function evaluate(condition: Condition, ctx: ValueContext): boolean {
  if ("all" in condition) return condition.all.every((c) => evaluate(c, ctx));
  if ("any" in condition) return condition.any.some((c) => evaluate(c, ctx));
  if ("not" in condition) return !evaluate(condition.not, ctx);

  const read = readValue(ctx, condition.ref);
  if (condition.op === "stale") return read.stale;
  if (read.stale || read.missing) return false;
  if (condition.op === "truthy") return truthy(read.value);
  if (condition.op === "falsy") return !truthy(read.value);
  if (!("value" in condition)) return false;
  return compare(read.value, condition.op, condition.value);
}

/** Whether any value the condition reads is stale. */
export function readsStale(condition: Condition, ctx: ValueContext): boolean {
  if ("all" in condition) return condition.all.some((c) => readsStale(c, ctx));
  if ("any" in condition) return condition.any.some((c) => readsStale(c, ctx));
  if ("not" in condition) return readsStale(condition.not, ctx);
  return readValue(ctx, condition.ref).stale;
}
