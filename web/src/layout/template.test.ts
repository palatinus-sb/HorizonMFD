import { describe, expect, it } from "vitest";
import { insertAt, placeholderFor, renderTemplate } from "./template";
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
});
