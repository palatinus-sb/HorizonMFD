import { describe, expect, it } from "vitest";
import { insertAt, mergeValues, namedValueProblem, newValueName, placeholderFor, renamePlaceholders, renderTemplate } from "./template";
import { ctxWith } from "./testing";

describe("inserting placeholders", () => {
  it("writes a field's placeholder", () => {
    expect(placeholderFor({ section: "vehicle", path: "state.gear" })).toBe("{vehicle.state.gear}");
  });

  it("inserts at the caret, over a selection, and clamps to the text", () => {
    expect(insertAt("QT ", "{x.y}", 3)).toEqual({ text: "QT {x.y}", caret: 8 });
    expect(insertAt("GEAR UP", "{x.y}", 5, 7)).toEqual({ text: "GEAR {x.y}", caret: 10 });
    expect(insertAt("AB", "{x.y}", 7, 2)).toEqual({ text: "AB{x.y}", caret: 7 });
    expect(insertAt("", "{value}", 0)).toEqual({ text: "{value}", caret: 7 });
  });

  it("makes placeholders that fill in", () => {
    const ctx = ctxWith({ vehicle: { state: { gear: "DOWN" } } });
    expect(renderTemplate(`GEAR ${placeholderFor({ section: "vehicle", path: "state.gear" })}`, ctx)).toBe("GEAR DOWN");
  });

  it("take a list's last item and length", () => {
    const ctx = ctxWith({ actor: { places: [{ name: "Stanton" }, { name: "Orison" }] } });
    expect(renderTemplate("{actor.places.last.name} ({actor.places.length})", ctx)).toBe("Orison (2)");
  });
});

describe("named values", () => {
  const qt = { name: "qt", section: "vehicle", path: "fuel.qt", format: { scale: 100, decimals: 1, unit: "%" } };
  const ctx = { ...ctxWith({ vehicle: { fuel: { qt: 0.4567 }, gear: "GEAR_DOWN" } }), values: [qt] };

  it("fill in with their own format, :N overriding the decimals", () => {
    expect(renderTemplate("QT {qt}", ctx)).toBe("QT 45.7%");
    expect(renderTemplate("QT {qt:0}", ctx)).toBe("QT 46%");
  });

  it("use enum labels and show limits", () => {
    const gear = { name: "gear", section: "vehicle", path: "gear", format: { enumLabels: { GEAR_DOWN: "DN" } } };
    const hidden = { name: "hidden", section: "vehicle", path: "fuel.qt", format: { showMin: 1 } };
    expect(renderTemplate("{gear} {hidden}", { ...ctx, values: [gear, hidden] })).toBe("DN —");
  });

  it("leave unknown names as typed, and {value} to the binding", () => {
    expect(renderTemplate("{nope} {value}", ctx)).toBe("{nope} {value}");
  });

  it("take the widget's own over the layout's", () => {
    const own = { ...qt, format: { decimals: 0 } };
    const merged = mergeValues([qt], [own]);
    expect(merged).toEqual([own]);
    expect(renderTemplate("{qt}", { ...ctx, values: merged })).toBe("0");
    expect(mergeValues([qt], undefined)).toEqual([qt]);
  });

  it("rename their placeholders, keeping the decimals", () => {
    expect(renamePlaceholders("{qt} {qt:2} {qtx} {vehicle.qt}", "qt", "quantum")).toBe("{quantum} {quantum:2} {qtx} {vehicle.qt}");
  });

  it("check names and find free ones", () => {
    expect(namedValueProblem("fuel_1", [])).toBeNull();
    expect(namedValueProblem("1fuel", [])).not.toBeNull();
    expect(namedValueProblem("value", [])).not.toBeNull();
    expect(namedValueProblem("fuel", ["fuel"])).not.toBeNull();
    expect(newValueName(["v1"])).toBe("v2");
    expect(newValueName([], "quantum_fuel")).toBe("quantum_fuel");
    expect(newValueName(["quantum_fuel"], "quantum_fuel")).toBe("v1");
  });
});
