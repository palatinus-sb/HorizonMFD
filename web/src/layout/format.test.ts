import { describe, expect, it } from "vitest";
import { formatValue, NO_VALUE } from "./format";
import { renderTemplate } from "./template";
import { ctxWith } from "./testing";

describe("formatValue", () => {
  it("shows numbers outside showMin–showMax as missing, comparing raw values", () => {
    const format = { showMin: 0, showMax: 100_000, scale: 0.001, decimals: 1, unit: "km" };
    expect(formatValue(5000, format)).toBe("5.0 km");
    expect(formatValue(100_000, format)).toBe("100.0 km");
    expect(formatValue(0, format)).toBe("0.0 km");
    expect(formatValue(250_000_000, format)).toBe(NO_VALUE);
    expect(formatValue(-1, format)).toBe(NO_VALUE);
    expect(formatValue("250000000", format)).toBe(NO_VALUE);
    expect(formatValue(-5e9, { showMax: 10 })).toBe("-5000000000");
    expect(formatValue(5e9, { showMin: 10 })).toBe("5000000000");
  });

  it("limits values that go both ways, like vertical speed, with a negative showMin", () => {
    const format = { showMin: -1000, showMax: 1000, decimals: 0, unit: "m/s" };
    expect(formatValue(-250, format)).toBe("-250 m/s");
    expect(formatValue(250, format)).toBe("250 m/s");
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
    expect(formatValue(1234.5, { scale: 0.001, decimals: 2, unit: "km" })).toBe("1.23 km");
    expect(formatValue(21.25, { decimals: 1, unit: "°C" })).toBe("21.3°C");
    expect(formatValue(0.1 + 0.2)).toBe("0.3");
    expect(formatValue("1500", { unit: "aUEC" })).toBe("1500 aUEC");
  });

  it("lets a placeholder override the decimals", () => {
    expect(formatValue(3.14159, { decimals: 4 }, 1)).toBe("3.1");
  });

  it("maps enum labels and keeps other strings", () => {
    const format = { enumLabels: { ACTOR_LOCOMOTION_STATE_EVA: "EVA" } };
    expect(formatValue("ACTOR_LOCOMOTION_STATE_EVA", format)).toBe("EVA");
    expect(formatValue("ACTOR_LOCOMOTION_STATE_SEATED", format)).toBe("ACTOR_LOCOMOTION_STATE_SEATED");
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
