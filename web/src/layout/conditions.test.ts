import { describe, expect, it } from "vitest";
import { evaluate, isCondition, isWidgetHidden } from "./conditions";
import { ctxWith } from "./testing";
import type { Condition } from "./types";

const ctx = ctxWith({
  vehicle: { gear: "VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED", speed: 120, lights: false, name: "", uec: "1500" },
});
const ref = (path: string, maxAge?: number) => ({ section: "vehicle", path, maxAge });

describe("evaluate", () => {
  it("compares enums by name and numbers as numbers", () => {
    expect(evaluate({ ref: ref("gear"), op: "==", value: "VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED" }, ctx)).toBe(true);
    expect(evaluate({ ref: ref("gear"), op: "!=", value: "VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED" }, ctx)).toBe(false);
    expect(evaluate({ ref: ref("speed"), op: ">", value: 100 }, ctx)).toBe(true);
    expect(evaluate({ ref: ref("speed"), op: "<=", value: "120" }, ctx)).toBe(true);
    expect(evaluate({ ref: ref("uec"), op: ">=", value: 1000 }, ctx)).toBe(true);
    expect(evaluate({ ref: ref("gear"), op: ">", value: 1 }, ctx)).toBe(false);
  });

  it("compares booleans as booleans", () => {
    expect(evaluate({ ref: ref("lights"), op: "==", value: false }, ctx)).toBe(true);
    expect(evaluate({ ref: ref("lights"), op: "==", value: 0 }, ctx)).toBe(false);
  });

  it("compares a list's length and last item, an empty list counting 0", () => {
    const lists = ctxWith({ vehicle: { faces: [1, 0.5], none: [] } });
    expect(evaluate({ ref: ref("faces.length"), op: "==", value: 2 }, lists)).toBe(true);
    expect(evaluate({ ref: ref("faces.last"), op: "<", value: 0.6 }, lists)).toBe(true);
    expect(evaluate({ ref: ref("none.length"), op: "==", value: 0 }, lists)).toBe(true);
    expect(evaluate({ ref: ref("none.last"), op: "falsy" }, lists)).toBe(false);
  });

  it("handles truthy and falsy", () => {
    expect(evaluate({ ref: ref("lights"), op: "falsy" }, ctx)).toBe(true);
    expect(evaluate({ ref: ref("name"), op: "truthy" }, ctx)).toBe(false);
    expect(evaluate({ ref: ref("speed"), op: "truthy" }, ctx)).toBe(true);
  });

  it("is false for missing values; old values still count, and \"stale\" never matches", () => {
    const old = ctxWith({ vehicle: { speed: 0, lights: true } }, 60_000);
    expect(evaluate({ ref: ref("lights", 5000), op: "truthy" }, old)).toBe(true);
    expect(evaluate({ ref: ref("lights", 5000), op: "stale" }, old)).toBe(false);
    expect(evaluate({ ref: ref("missing"), op: "falsy" }, ctx)).toBe(false);
    expect(evaluate({ ref: ref("missing"), op: "!=", value: 1 }, ctx)).toBe(false);
  });

  it("combines with all, any and not", () => {
    const yes: Condition = { ref: ref("speed"), op: ">", value: 1 };
    const no: Condition = { ref: ref("speed"), op: "<", value: 1 };
    expect(evaluate({ all: [yes, yes] }, ctx)).toBe(true);
    expect(evaluate({ all: [yes, no] }, ctx)).toBe(false);
    expect(evaluate({ any: [no, yes] }, ctx)).toBe(true);
    expect(evaluate({ any: [] }, ctx)).toBe(false);
    expect(evaluate({ not: no }, ctx)).toBe(true);
  });
});

describe("isCondition", () => {
  it("takes every shape the editor makes", () => {
    const rule: Condition = { ref: ref("speed"), op: ">", value: 0 };
    const flag: Condition = { ref: ref("on"), op: "truthy" };
    for (const c of [rule, flag, { not: rule }, { all: [rule, { any: [flag, { not: rule }] }] }]) expect(isCondition(c)).toBe(true);
  });

  it("refuses anything evaluate can't take, at any depth", () => {
    const bad = [undefined, null, "yes", {}, [], { op: "truthy" }, { ref: { section: "x" }, op: "truthy" }, { ref: ref("on") }, { ref: ref("on"), op: "==" }, { all: {} }, { not: {} }, { any: [{ all: [{}] }] }];
    for (const c of bad) expect(isCondition(c), JSON.stringify(c)).toBe(false);
  });
});

describe("isWidgetHidden", () => {
  it("hides only while the condition matches", () => {
    expect(isWidgetHidden({}, ctx)).toBe(false);
    expect(isWidgetHidden({ hiddenWhen: { ref: ref("speed"), op: ">", value: 100 } }, ctx)).toBe(true);
    expect(isWidgetHidden({ hiddenWhen: { ref: ref("speed"), op: ">", value: 200 } }, ctx)).toBe(false);
  });

  it("shows the widget while the value is missing", () => {
    expect(isWidgetHidden({ hiddenWhen: { ref: ref("missing"), op: "truthy" } }, ctx)).toBe(false);
  });
});
