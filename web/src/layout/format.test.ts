import { describe, expect, it } from "vitest";
import { formatValue, NO_VALUE } from "./format";
import { renderTemplate } from "./template";
import { ctxWith } from "./testing";

describe("formatValue", () => {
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

  it("dashes missing or stale values and leaves unknown placeholders", () => {
    expect(renderTemplate("{vehicle.nope}", ctx)).toBe(NO_VALUE);
    expect(renderTemplate("{value}", ctx, { ...binding, maxAge: 1000 })).toBe(NO_VALUE);
    expect(renderTemplate("{value}", ctx)).toBe("{value}");
    expect(renderTemplate("{nodot} {{x}}", ctx)).toBe("{nodot} {{x}}");
  });
});
