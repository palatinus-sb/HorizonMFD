import type { CompareOp, Condition, ValueRef } from "../layout/types";
import type { ValueKind } from "./schema";

// Editing conditions (docs/PLAN.md 2.5.3) as pure functions. The editor shows a condition as a
// list of items joined by "all" or "any"; each item is a rule or a nested group, and may be
// negated (`{ not }`). A single rule is stored as itself, not as a group of one.

export type Rule = Extract<Condition, { ref: ValueRef }>;
export type GroupKind = "all" | "any";
export type RuleOp = Rule["op"];

export function isRule(c: Condition): c is Rule {
  return "ref" in c;
}

export function isGroup(c: Condition): c is { all: Condition[] } | { any: Condition[] } {
  return "all" in c || "any" in c;
}

export function groupKind(c: Condition): GroupKind {
  return "any" in c ? "any" : "all";
}

/** The items of a group, or the condition itself as the only item. */
export function itemsOf(c: Condition): Condition[] {
  if ("all" in c) return c.all;
  if ("any" in c) return c.any;
  return [c];
}

function makeGroup(kind: GroupKind, items: Condition[]): Condition {
  return kind === "all" ? { all: items } : { any: items };
}

export function setGroupKind(c: Condition, kind: GroupKind): Condition {
  return isGroup(c) && groupKind(c) !== kind ? makeGroup(kind, itemsOf(c)) : c;
}

export function isNegated(c: Condition): c is { not: Condition } {
  return "not" in c;
}

/** The condition without its `not`. */
export function inner(c: Condition): Condition {
  return isNegated(c) ? c.not : c;
}

export function setNegated(c: Condition, negated: boolean): Condition {
  if (negated === isNegated(c)) return c;
  return negated ? { not: c } : inner(c);
}

/** Adds an item: to the group's list, or making a group ("all") of a single rule and the new item. */
export function addItem(c: Condition | undefined, item: Condition): Condition {
  if (!c) return item;
  if (isGroup(c)) return makeGroup(groupKind(c), [...itemsOf(c), item]);
  return { all: [c, item] };
}

export function replaceItem(c: Condition, index: number, next: Condition): Condition {
  if (!isGroup(c)) return index === 0 ? next : c;
  const items = itemsOf(c).map((item, i) => (i === index ? next : item));
  return makeGroup(groupKind(c), items);
}

/** Removes an item. A group left with one item becomes that item; with none, undefined. */
export function removeItem(c: Condition, index: number): Condition | undefined {
  if (!isGroup(c)) return index === 0 ? undefined : c;
  const items = itemsOf(c).filter((_, i) => i !== index);
  if (items.length === 0) return undefined;
  if (items.length === 1) return items[0];
  return makeGroup(groupKind(c), items);
}

const COMPARE: CompareOp[] = ["==", "!=", ">", ">=", "<", "<="];

export const OP_LABELS: Record<RuleOp, string> = {
  "==": "is",
  "!=": "is not",
  ">": ">",
  ">=": "≥",
  "<": "<",
  "<=": "≤",
  truthy: "is on / set",
  falsy: "is off / empty",
  stale: "is stale (not applied)",
};

/** The operators that make sense for a kind of value. `stale` is never offered (it never matches). */
export function opsFor(kind: ValueKind | undefined): RuleOp[] {
  switch (kind) {
    case "number":
      return [...COMPARE, "truthy", "falsy"];
    case "boolean":
      return ["truthy", "falsy"];
    case "enum":
    case "string":
      return ["==", "!=", "truthy", "falsy"];
    default:
      return [...COMPARE, "truthy", "falsy"];
  }
}

/** Whether an operator compares with a value. */
export function takesValue(op: RuleOp): op is CompareOp {
  return (COMPARE as string[]).includes(op);
}

/** A first rule for a freshly picked field: something that reads naturally for its kind. */
export function newRule(ref: ValueRef, kind: ValueKind | undefined, enumValues?: string[]): Rule {
  const r = { section: ref.section, path: ref.path };
  switch (kind) {
    case "boolean":
      return { ref: r, op: "truthy" };
    case "enum":
      return enumValues?.length ? { ref: r, op: "==", value: enumValues[0] } : { ref: r, op: "truthy" };
    case "number":
      return { ref: r, op: ">", value: 0 };
    case "string":
      return { ref: r, op: "==", value: "" };
    default:
      return { ref: r, op: "truthy" };
  }
}

/** Typed text as a rule value: a number for number fields, else the text. */
export function coerceValue(text: string, kind: ValueKind | undefined): string | number {
  if (kind === "number" && text.trim() !== "" && Number.isFinite(Number(text))) return Number(text);
  return text;
}

/** Changes a rule's operator, keeping or adding a value as the operator needs. */
export function withOp(rule: Rule, op: RuleOp, kind: ValueKind | undefined, enumValues?: string[]): Rule {
  if (!takesValue(op)) return { ref: rule.ref, op } as Rule;
  const value = "value" in rule ? rule.value : kind === "number" ? 0 : (enumValues?.[0] ?? "");
  return { ref: rule.ref, op, value };
}

/** A short text for a condition, e.g. `vehicle.gear is DOWN and not vehicle.seated is on / set`. */
export function describeCondition(c: Condition): string {
  if (isNegated(c)) return `not ${describeCondition(c.not)}`;
  if (isGroup(c)) {
    const parts = itemsOf(c).map((item) => (isGroup(item) ? `(${describeCondition(item)})` : describeCondition(item)));
    return parts.join(groupKind(c) === "all" ? " and " : " or ");
  }
  const field = `${c.ref.section}.${c.ref.path}`;
  return "value" in c ? `${field} ${OP_LABELS[c.op]} ${String(c.value)}` : `${field} ${OP_LABELS[c.op]}`;
}
