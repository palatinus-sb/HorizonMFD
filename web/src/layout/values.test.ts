import { describe, expect, it } from "vitest";
import { ctxWith, NOW } from "./testing";
import { getPath, readValue, toNumber } from "./values";

describe("getPath", () => {
  const data = { state: { flight: { gear: "DEPLOYED" } }, list: [{ amount: 3 }, { amount: 5 }], zero: 0 };

  it("walks objects and array indexes", () => {
    expect(getPath(data, "state.flight.gear")).toBe("DEPLOYED");
    expect(getPath(data, "list.1.amount")).toBe(5);
    expect(getPath(data, "list.-1.amount")).toBe(5);
    expect(getPath(data, "zero")).toBe(0);
    expect(getPath(data, "")).toBe(data);
  });

  it("gives undefined for missing paths", () => {
    expect(getPath(data, "state.nope.gear")).toBeUndefined();
    expect(getPath(data, "list.x")).toBeUndefined();
    expect(getPath(data, "zero.more")).toBeUndefined();
    expect(getPath(data, "toString")).toBeUndefined();
    expect(getPath(null, "a")).toBeUndefined();
  });
});

describe("readValue", () => {
  it("reads a fresh value", () => {
    expect(readValue(ctxWith({ vehicle: { speed: 12 } }, 100), { section: "vehicle", path: "speed", maxAge: 2000 })).toEqual({
      value: 12,
      stale: false,
      missing: false,
    });
  });

  it("is stale past maxAge, and without any data when a maxAge is set", () => {
    const ctx = ctxWith({ vehicle: { speed: 12 } }, 3000);
    expect(readValue(ctx, { section: "vehicle", path: "speed", maxAge: 2000 }).stale).toBe(true);
    expect(readValue(ctx, { section: "vehicle", path: "speed" })).toMatchObject({ value: 12, stale: false });
    expect(readValue({ sections: {}, now: NOW }, { section: "actor", path: "x", maxAge: 1000 }).stale).toBe(true);
  });

  it("is missing for null and absent values", () => {
    const ctx = ctxWith({ vehicle: { name: null } });
    expect(readValue(ctx, { section: "vehicle", path: "name" })).toEqual({ value: undefined, stale: false, missing: true });
    expect(readValue(ctx, { section: "weapons", path: "x" }).missing).toBe(true);
  });
});

describe("toNumber", () => {
  it("accepts numbers, numeric strings and booleans", () => {
    expect(toNumber(1.5)).toBe(1.5);
    expect(toNumber("1234567890123")).toBe(1234567890123);
    expect(toNumber(true)).toBe(1);
    expect(toNumber("abc")).toBeUndefined();
    expect(toNumber("")).toBeUndefined();
    expect(toNumber(Number.NaN)).toBeUndefined();
  });
});
