import { describe, expect, it } from "vitest";
import { isPendingOver, resolveWidget, startPending, stateSignature } from "./states";
import { ctxWith, NOW } from "./testing";
import type { Widget } from "./types";

const gearRef = { section: "vehicle", path: "gear", maxAge: 5000 };
const gear: Widget = {
  id: "gear",
  type: "button",
  position: { x: 0, y: 0, w: 1, h: 1 },
  text: "GEAR",
  style: { background: "#111", foreground: "#fff" },
  states: {
    pendingTimeoutMs: 3000,
    disabled: { when: { ref: { section: "vehicle", path: "seated" }, op: "falsy" } },
    processing: { when: { ref: gearRef, op: "==", value: "MOVING" }, text: "MOVING…", animation: "pulse" },
    active: { when: { ref: gearRef, op: "==", value: "DOWN" }, text: "DOWN {vehicle.gear}", style: { foreground: "#0f0" } },
    idle: { text: "UP" },
  },
};
const ctx = (gearState: string, seated = true, age = 0) => ctxWith({ vehicle: { gear: gearState, seated } }, age);

describe("resolveWidget", () => {
  it("picks disabled, then processing, then active, then idle", () => {
    expect(resolveWidget(gear, ctx("DOWN", false)).state).toBe("disabled");
    expect(resolveWidget(gear, ctx("MOVING")).state).toBe("processing");
    expect(resolveWidget(gear, ctx("DOWN")).state).toBe("active");
    expect(resolveWidget(gear, ctx("UP")).state).toBe("idle");
  });

  it("uses the state's look over the base", () => {
    const active = resolveWidget(gear, ctx("DOWN"));
    expect(active.text).toBe("DOWN DOWN");
    expect(active.style).toEqual({ background: "#111", foreground: "#0f0" });
    expect(active.animation).toBe("none");
    expect(resolveWidget(gear, ctx("MOVING")).animation).toBe("pulse");
    expect(resolveWidget(gear, ctx("UP")).text).toBe("UP");
    expect(resolveWidget({ ...gear, states: undefined }, ctx("UP")).text).toBe("GEAR");
  });

  it("fills the subtitle like the text, and lets a state replace it", () => {
    const withSub: Widget = { ...gear, subtitle: "gear {vehicle.gear}" };
    expect(resolveWidget(withSub, ctx("UP")).subtitle).toBe("gear UP");
    const states = { ...gear.states!, active: { ...gear.states!.active!, subtitle: "locked" } };
    expect(resolveWidget({ ...withSub, states }, ctx("DOWN")).subtitle).toBe("locked");
    expect(resolveWidget(gear, ctx("UP")).subtitle).toBeUndefined();
  });

  it("passes the icon through, the state's first", () => {
    const states = { ...gear.states!, active: { ...gear.states!.active!, icon: { image: "down.png" } } };
    const w: Widget = { ...gear, icon: { image: "up.png" }, states };
    expect(resolveWidget(w, ctx("UP")).icon).toEqual({ image: "up.png" });
    expect(resolveWidget(w, ctx("DOWN")).icon).toEqual({ image: "down.png" });
  });

  it("is inert when disabled or in a disabled group", () => {
    expect(resolveWidget(gear, ctx("UP", false)).inert).toBe(true);
    const inGroup = resolveWidget(gear, ctx("UP"), undefined, true);
    expect(inGroup.state).toBe("disabled");
    expect(inGroup.inert).toBe(true);
  });

  it("keeps using old data: staleness isn't judged per widget", () => {
    expect(resolveWidget(gear, ctx("DOWN", true, 60_000)).state).toBe("active");
  });

  it("formats the binding, its range and zone", () => {
    const bar: Widget = {
      id: "fuel",
      type: "bar",
      position: { x: 0, y: 0, w: 1, h: 1 },
      binding: {
        section: "vehicle",
        path: "fuel",
        format: { scale: 100, decimals: 0, unit: "%" },
        range: { min: 0, max: 1 },
        zones: [{ from: 0, to: 0.3, color: "red" }],
      },
    };
    const r = resolveWidget(bar, ctxWith({ vehicle: { fuel: 0.25 } }));
    expect(r).toMatchObject({ value: "25%", fraction: 0.25, zoneColor: "red", text: undefined, state: "idle" });
  });
});

describe("pending after press", () => {
  it("shows processing until a condition changes", () => {
    const before = ctx("UP");
    const pending = startPending(gear, before)!;
    expect(pending.until).toBe(NOW + 3000);
    expect(resolveWidget(gear, before, pending).state).toBe("processing");
    const moved = ctx("DOWN");
    expect(isPendingOver(pending, gear, moved)).toBe(true);
    expect(resolveWidget(gear, moved, pending).state).toBe("active");
  });

  it("ends after the timeout", () => {
    const pending = startPending(gear, ctx("UP"))!;
    const later = { ...ctx("UP"), now: NOW + 3000 };
    expect(resolveWidget(gear, later, pending).state).toBe("idle");
  });

  it("never overrides disabled, and needs a timeout", () => {
    const pending = startPending(gear, ctx("UP"))!;
    expect(resolveWidget(gear, ctx("UP", false), pending).state).toBe("disabled");
    expect(startPending({ ...gear, states: { ...gear.states, pendingTimeoutMs: undefined } }, ctx("UP"))).toBeUndefined();
  });

  it("shows a forced state with its look, whatever the conditions say", () => {
    const forced = resolveWidget(gear, ctx("UP"), undefined, false, "active");
    expect(forced.state).toBe("active");
    expect(forced.style.foreground).toBe("#0f0");
    expect(resolveWidget(gear, ctx("UP"), undefined, false, "disabled").inert).toBe(true);
  });

  it("signs every state condition", () => {
    expect(stateSignature(gear, ctx("DOWN"))).toBe("001");
    expect(stateSignature({ ...gear, states: undefined }, ctx("DOWN"))).toBe("");
  });
});
