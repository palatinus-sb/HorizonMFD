import { describe, expect, it } from "vitest";
import { contains, groupOf, isGroupDisabled, isWidgetDimmed, widgetsInGroup } from "./groups";
import { bounds, fraction, zoneColor } from "./range";
import { ctxWith } from "./testing";
import type { Group, Widget } from "./types";

describe("fraction", () => {
  const ctx = ctxWith({ actor: { health: { current: 75, max: 150 } }, vehicle: { fuel: 1.4 } });

  it("uses a fixed or a data-driven max", () => {
    expect(fraction({ section: "vehicle", path: "fuel", range: { min: 0, max: 2 } }, ctx)).toBeCloseTo(0.7);
    expect(
      fraction({ section: "actor", path: "health.current", range: { min: 0, max: { section: "actor", path: "health.max" } } }, ctx),
    ).toBe(0.5);
  });

  it("clamps, and needs a usable range and value", () => {
    expect(fraction({ section: "vehicle", path: "fuel", range: { min: 0, max: 1 } }, ctx)).toBe(1);
    expect(fraction({ section: "vehicle", path: "fuel" }, ctx)).toBeUndefined();
    expect(fraction({ section: "vehicle", path: "fuel", range: { min: 1, max: 1 } }, ctx)).toBeUndefined();
    expect(bounds({ section: "x", path: "y", range: { min: 0, max: { section: "actor", path: "nope" } } }, ctx)).toBeUndefined();
    expect(fraction({ section: "vehicle", path: "nope", range: { min: 0, max: 1 } }, ctx)).toBeUndefined();
  });
});

describe("zoneColor", () => {
  const zones = [
    { from: 0, to: 0.1, color: "red" },
    { from: 0.1, to: 0.3, color: "amber" },
  ];

  it("picks the zone of the value", () => {
    expect(zoneColor(zones, 0.05)).toBe("red");
    expect(zoneColor(zones, 0.1)).toBe("amber");
    expect(zoneColor(zones, 0.3)).toBe("amber");
    expect(zoneColor(zones, 0.5)).toBeUndefined();
    expect(zoneColor(undefined, 0.5)).toBeUndefined();
    expect(zoneColor(zones, undefined)).toBeUndefined();
  });
});

describe("groups", () => {
  const group: Group = {
    id: "g",
    position: { x: 0, y: 0, w: 2, h: 2 },
    frame: "line",
    disabledWhen: { ref: { section: "vehicle", path: "seated" }, op: "falsy" },
  };
  const inside: Widget = { id: "a", kind: "touch-button", label: "A", position: { x: 1, y: 1, w: 1, h: 1 } };
  const across: Widget = { id: "b", kind: "touch-button", label: "B", position: { x: 1, y: 1, w: 2, h: 1 } };

  it("finds members by position", () => {
    expect(contains(group.position, inside.position)).toBe(true);
    expect(widgetsInGroup(group, [inside, across])).toEqual([inside]);
    expect(groupOf(inside, [group])).toBe(group);
    expect(groupOf(across, [group])).toBeUndefined();
  });

  it("dims a widget by its own condition or its group's", () => {
    const seated = (is: boolean, nav: boolean) => ctxWith({ vehicle: { seated: is, nav } });
    const own: Widget = { ...inside, dimmedWhen: { ref: { section: "vehicle", path: "nav" }, op: "truthy" } };
    expect(isWidgetDimmed(own, [group], seated(true, true))).toBe(true);
    expect(isWidgetDimmed(own, [group], seated(false, false))).toBe(true);
    expect(isWidgetDimmed(own, [group], seated(false, true))).toBe(true);
    expect(isWidgetDimmed(own, [group], seated(true, false))).toBe(false);
    expect(isWidgetDimmed(own, [], seated(false, false))).toBe(false);
    expect(isWidgetDimmed(own, [group], ctxWith({}))).toBe(false);
  });

  it("evaluates disabledWhen", () => {
    expect(isGroupDisabled(group, ctxWith({ vehicle: { seated: false } }))).toBe(true);
    expect(isGroupDisabled(group, ctxWith({ vehicle: { seated: true } }))).toBe(false);
    expect(isGroupDisabled(group, ctxWith({ vehicle: { state: {} } }, 10))).toBe(false);
    expect(isGroupDisabled({ ...group, disabledWhen: undefined }, ctxWith({}))).toBe(false);
  });
});
