import { describe, expect, it } from "vitest";
import { evaluate, readsStale } from "./conditions";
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

  it("handles truthy and falsy", () => {
    expect(evaluate({ ref: ref("lights"), op: "falsy" }, ctx)).toBe(true);
    expect(evaluate({ ref: ref("name"), op: "truthy" }, ctx)).toBe(false);
    expect(evaluate({ ref: ref("speed"), op: "truthy" }, ctx)).toBe(true);
  });

  it("is false for missing and stale values, except the stale operator", () => {
    const old = ctxWith({ vehicle: { speed: 0, lights: true } }, 10_000);
    expect(evaluate({ ref: ref("lights", 5000), op: "truthy" }, old)).toBe(false);
    expect(evaluate({ ref: ref("lights", 5000), op: "falsy" }, old)).toBe(false);
    expect(evaluate({ ref: ref("lights", 5000), op: "stale" }, old)).toBe(true);
    expect(evaluate({ ref: ref("lights"), op: "stale" }, old)).toBe(false);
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

describe("readsStale", () => {
  it("finds stale refs anywhere in the tree", () => {
    const old = ctxWith({ vehicle: { speed: 1 } }, 10_000);
    expect(readsStale({ not: { any: [{ ref: ref("speed", 1000), op: "truthy" }] } }, old)).toBe(true);
    expect(readsStale({ ref: ref("speed"), op: "truthy" }, old)).toBe(false);
  });
});
