import { describe, expect, it } from "vitest";
import { formatDistance, formatDuration, formatValue, NO_VALUE } from "./format";
import { renderTemplate } from "./template";
import { ctxWith } from "./testing";

describe("formatValue", () => {
  it("takes any number of decimals (typing {value:120} must not break the page)", () => {
    expect(formatValue(1.5, {}, 120)).toHaveLength(102);
    expect(formatValue(1.5, { decimals: -3 })).toBe("2");
    expect(formatValue(1.5, { decimals: "x" as unknown as number })).toBe("1.5");
  });

  it("has no minus on a rounded zero", () => {
    expect(formatValue(-0.04, { decimals: 1 })).toBe("0.0");
    expect(formatValue(-0.06, { decimals: 1 })).toBe("-0.1");
    expect(formatValue(-0.04, { decimals: 1, unit: "m" })).toBe("0.0m");
  });

  it("only looks up labels that were set", () => {
    expect(formatValue("constructor", { enumLabels: { a: "A" } })).toBe("constructor");
    expect(formatValue("toString", { enumLabels: { a: "A" } }, undefined, true)).toBe("TOSTRING");
  });

  it("shows numbers outside showMin–showMax as missing, comparing raw values", () => {
    const format = { showMin: 0, showMax: 100_000, scale: 0.001, decimals: 1, unit: "km" };
    expect(formatValue(5000, format)).toBe("5.0km");
    expect(formatValue(100_000, format)).toBe("100.0km");
    expect(formatValue(0, format)).toBe("0.0km");
    expect(formatValue(250_000_000, format)).toBe(NO_VALUE);
    expect(formatValue(-1, format)).toBe(NO_VALUE);
    expect(formatValue("250000000", format)).toBe(NO_VALUE);
    expect(formatValue(-5e9, { showMax: 10 })).toBe("-5000000000");
    expect(formatValue(5e9, { showMin: 10 })).toBe("5000000000");
  });

  it("limits values that go both ways, like vertical speed, with a negative showMin", () => {
    const format = { showMin: -1000, showMax: 1000, decimals: 0, unit: "m/s" };
    expect(formatValue(-250, format)).toBe("-250m/s");
    expect(formatValue(250, format)).toBe("250m/s");
    expect(formatValue(-25_000, format)).toBe(NO_VALUE);
    expect(formatValue(25_000, format)).toBe(NO_VALUE);
  });

  it("compares the size with showAbsolute, hiding a band around zero", () => {
    const format = { showMin: 1, showMax: 1000, showAbsolute: true, decimals: 1 };
    expect(formatValue(0, format)).toBe(NO_VALUE);
    expect(formatValue(-0.4, format)).toBe(NO_VALUE);
    expect(formatValue(0.7, format)).toBe(NO_VALUE);
    expect(formatValue(-1, format)).toBe("-1.0");
    expect(formatValue(1, format)).toBe("1.0");
    expect(formatValue(-12.5, format)).toBe("-12.5");
    expect(formatValue(-25_000, format)).toBe(NO_VALUE);
    expect(formatValue(25_000, format)).toBe(NO_VALUE);
  });

  it("applies scale, decimals and unit", () => {
    expect(formatValue(0.4567, { scale: 100, decimals: 0, unit: "%" })).toBe("46%");
    expect(formatValue(1234.5, { scale: 0.001, decimals: 2, unit: "km" })).toBe("1.23km");
    expect(formatValue(21.25, { decimals: 1, unit: "°C" })).toBe("21.3°C");
    expect(formatValue(0.1 + 0.2)).toBe("0.3");
    expect(formatValue("1500", { unit: "aUEC" })).toBe("1500aUEC");
  });

  it("lets a placeholder override the decimals", () => {
    expect(formatValue(3.14159, { decimals: 4 }, 1)).toBe("3.1");
  });

  it("maps enum labels and keeps other strings", () => {
    const format = { enumLabels: { ACTOR_LOCOMOTION_STATE_EVA: "EVA" } };
    expect(formatValue("ACTOR_LOCOMOTION_STATE_EVA", format)).toBe("EVA");
    expect(formatValue("ACTOR_LOCOMOTION_STATE_SEATED", format)).toBe("ACTOR_LOCOMOTION_STATE_SEATED");
  });

  it("writes the unit as typed: a space only when it has one, and never in capitals", () => {
    expect(formatValue(5, { unit: " km" })).toBe("5 km");
    expect(formatValue(5, { unit: "km" }, undefined, true)).toBe("5km");
    expect(formatValue("Seated", {}, undefined, true)).toBe("SEATED");
    expect(formatValue(true, {}, undefined, true)).toBe("YES");
    const ctx = ctxWith({ vehicle: { alt: 5 } });
    expect(renderTemplate("alt {value} left", ctx, { section: "vehicle", path: "alt", format: { unit: "km" } }, true)).toBe("ALT 5km LEFT");
    expect(renderTemplate("alt {nope}", ctx, undefined, true)).toBe("ALT {nope}");
  });

  it("writes yes/no values with their labels, else Yes and No", () => {
    const enumLabels = { true: "SAFE", false: "UNSAFE" };
    expect([true, false].map((v) => formatValue(v, { enumLabels }))).toEqual(["SAFE", "UNSAFE"]);
    expect([true, false].map((v) => formatValue(v, { enumLabels: { false: "UNSAFE" } }))).toEqual(["Yes", "UNSAFE"]);
    expect([true, false].map((v) => formatValue(v))).toEqual(["Yes", "No"]);
  });

  it("shows a dash for missing values and objects", () => {
    expect(formatValue(undefined)).toBe(NO_VALUE);
    expect(formatValue(null)).toBe(NO_VALUE);
    expect(formatValue({ a: 1 })).toBe(NO_VALUE);
    expect(formatValue(true)).toBe("Yes");
  });

  it("shows missingText instead of the dash, also outside the limits", () => {
    const format = { missingText: "OFF", showMin: 1 };
    expect(formatValue(undefined, format)).toBe("OFF");
    expect(formatValue({ a: 1 }, format)).toBe("OFF");
    expect(formatValue(0.5, format)).toBe("OFF");
    expect(formatValue(2, format)).toBe("2");
    expect(formatValue(undefined, { missingText: " " })).toBe(" ");
  });
});

describe("renderTemplate", () => {
  const ctx = ctxWith({ vehicle: { fuel: 0.756, name: "Gladius" }, weapons: { countermeasures: [{ amount: 12 }] } }, 3000);
  const binding = { section: "vehicle", path: "fuel", format: { scale: 100, decimals: 1, unit: "%" } };

  it("fills {value} with the binding's format", () => {
    expect(renderTemplate("QT {value}", ctx, binding)).toBe("QT 75.6%");
    expect(renderTemplate("QT {value:0}", ctx, binding)).toBe("QT 76%");
  });

  it("fills other fields by section and path", () => {
    expect(renderTemplate("{vehicle.name} · {weapons.countermeasures.0.amount}", ctx)).toBe("Gladius · 12");
    expect(renderTemplate("{vehicle.fuel:2}", ctx)).toBe("0.76");
  });

  it("dashes missing values and leaves unknown placeholders", () => {
    expect(renderTemplate("{vehicle.nope}", ctx)).toBe(NO_VALUE);
    expect(renderTemplate("{value}", ctx, { ...binding, path: "nope" })).toBe(NO_VALUE);
    expect(renderTemplate("{value}", ctx)).toBe("{value}");
    expect(renderTemplate("{nodot} {{x}}", ctx)).toBe("{nodot} {{x}}");
  });
});

describe("formatDuration", () => {
  it("writes m:ss, and h:mm:ss from an hour", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(65.4)).toBe("1:05");
    expect(formatDuration(3599.6)).toBe("1:00:00");
    expect(formatDuration(3725)).toBe("1:02:05");
  });

  it("shows a missing or negative time as missing", () => {
    expect(formatDuration(undefined)).toBe(NO_VALUE);
    expect(formatDuration(-1)).toBe(NO_VALUE);
    expect(formatDuration(Number.NaN)).toBe(NO_VALUE);
  });
});

describe("formatDistance", () => {
  it("picks the largest unit it fills, with about 3 significant digits", () => {
    expect(formatDistance(850)).toBe("850m");
    expect(formatDistance(0)).toBe("0m");
    expect(formatDistance(12_345)).toBe("12.3km");
    expect(formatDistance(4_560_000)).toBe("4.56Mm");
    expect(formatDistance(1.24e9)).toBe("1.24Gm");
    expect(formatDistance(123.4e9)).toBe("123Gm");
  });

  it("moves up a unit when rounding fills it", () => {
    expect([999.4, 999.6, 9_999, 999_999, 999.9e6].map(formatDistance)).toEqual(["999m", "1.00km", "10.0km", "1.00Mm", "1.00Gm"]);
  });

  it("shows a missing or negative distance as missing", () => {
    expect(formatDistance(undefined)).toBe(NO_VALUE);
    expect(formatDistance(-5)).toBe(NO_VALUE);
  });
});
