import { describe, expect, it } from "vitest";
import type { Condition } from "../layout/types";
import {
  addItem,
  coerceValue,
  describeCondition,
  newRule,
  opsFor,
  removeItem,
  replaceItem,
  setGroupKind,
  setNegated,
  withOp,
  type Rule,
} from "./conditions";

const gear: Rule = { ref: { section: "vehicle", path: "gear" }, op: "==", value: "DOWN" };
const seated: Rule = { ref: { section: "vehicle", path: "seated" }, op: "truthy" };

describe("building a condition", () => {
  it("keeps a single rule as itself, and makes a group when a second one is added", () => {
    expect(addItem(undefined, gear)).toBe(gear);
    expect(addItem(gear, seated)).toEqual({ all: [gear, seated] });
    expect(addItem({ any: [gear] }, seated)).toEqual({ any: [gear, seated] });
  });

  it("switches between all and any", () => {
    expect(setGroupKind({ all: [gear, seated] }, "any")).toEqual({ any: [gear, seated] });
    expect(setGroupKind(gear, "any")).toBe(gear);
  });

  it("replaces and removes items, unwrapping a group of one", () => {
    const both: Condition = { all: [gear, seated] };
    expect(replaceItem(both, 1, { not: seated })).toEqual({ all: [gear, { not: seated }] });
    expect(replaceItem(gear, 0, seated)).toBe(seated);
    expect(removeItem(both, 0)).toBe(seated);
    expect(removeItem(gear, 0)).toBeUndefined();
    expect(removeItem({ any: [gear, seated, gear] }, 1)).toEqual({ any: [gear, gear] });
  });

  it("negates and un-negates", () => {
    expect(setNegated(gear, true)).toEqual({ not: gear });
    expect(setNegated({ not: gear }, false)).toBe(gear);
    expect(setNegated(gear, false)).toBe(gear);
  });
});

describe("rules", () => {
  it("start with something natural for the field's kind", () => {
    const ref = { section: "s", path: "p" };
    expect(newRule(ref, "boolean")).toEqual({ ref, op: "truthy" });
    expect(newRule(ref, "enum", ["UP", "DOWN"])).toEqual({ ref, op: "==", value: "UP" });
    expect(newRule(ref, "number")).toEqual({ ref, op: ">", value: 0 });
    expect(newRule({ ...ref, maxAge: 5 }, "string")).toEqual({ ref, op: "==", value: "" });
  });

  it("offer the operators that fit, never stale", () => {
    expect(opsFor("boolean")).toEqual(["truthy", "falsy"]);
    expect(opsFor("enum")).not.toContain(">");
    expect(opsFor("number")).toContain(">=");
    expect(opsFor(undefined)).not.toContain("stale");
  });

  it("keep or add a value when the operator changes", () => {
    expect(withOp(gear, "!=", "enum")).toEqual({ ...gear, op: "!=" });
    expect(withOp(gear, "truthy", "enum")).toEqual({ ref: gear.ref, op: "truthy" });
    expect(withOp(seated, ">", "number")).toEqual({ ref: seated.ref, op: ">", value: 0 });
    expect(withOp(seated, "==", "enum", ["A"])).toEqual({ ref: seated.ref, op: "==", value: "A" });
  });

  it("read typed numbers as numbers only for number fields", () => {
    expect(coerceValue("12.5", "number")).toBe(12.5);
    expect(coerceValue("12", "string")).toBe("12");
    expect(coerceValue("", "number")).toBe("");
  });
});

describe("describeCondition", () => {
  it("reads like a sentence", () => {
    expect(describeCondition({ all: [gear, { not: seated }, { any: [gear, seated] }] })).toBe(
      "vehicle.gear is DOWN and not vehicle.seated is on / set and (vehicle.gear is DOWN or vehicle.seated is on / set)",
    );
  });
});
