import { describe, expect, it } from "vitest";
import { defaultColor, isPendingOver, resolveWidget, startPending, stateSignature } from "./states";
import { themeRef } from "./theme";
import { ctxWith, NOW } from "./testing";
import { statesFor, type Widget } from "./types";

const gearRef = { section: "vehicle", path: "gear", maxAge: 5000 };
const gear: Widget = {
  id: "gear",
  type: "toggle",
  position: { x: 0, y: 0, w: 1, h: 1 },
  text: "GEAR",
  style: { background: "#111", foreground: "#fff", fontSize: "l" },
  states: {
    pendingTimeoutMs: 3000,
    processing: { when: { ref: gearRef, op: "==", value: "MOVING" }, text: "MOVING…", animation: "pulse" },
    active: { when: { ref: gearRef, op: "==", value: "DOWN" }, text: "DOWN {vehicle.gear}", color: "#0f0" },
    idle: { text: "UP" },
  },
};
const ctx = (gearState: string, age = 0) => ctxWith({ vehicle: { gear: gearState } }, age);

const flares: Widget = {
  id: "flares",
  type: "button",
  position: { x: 0, y: 0, w: 1, h: 1 },
  text: "FLARES",
  states: { idle: { text: "READY" }, pressed: { text: "FIRING", color: "#f00" } },
};

describe("statesFor", () => {
  it("gives buttons standby and pressed, toggles standby, active and processing, displays none", () => {
    expect(statesFor("button")).toEqual(["idle", "pressed"]);
    expect(statesFor("toggle")).toEqual(["idle", "active", "processing"]);
    expect(statesFor("indicator")).toEqual([]);
  });
});

describe("resolveWidget", () => {
  it("picks processing, then on, then idle for a toggle", () => {
    expect(resolveWidget(gear, ctx("MOVING")).state).toBe("processing");
    expect(resolveWidget(gear, ctx("DOWN")).state).toBe("active");
    expect(resolveWidget(gear, ctx("UP")).state).toBe("idle");
  });

  it("uses the state's look over the base", () => {
    const on = resolveWidget(gear, ctx("DOWN"));
    expect(on.text).toBe("DOWN DOWN");
    expect(on.color).toBe("#0f0");
    // Buttons and toggles keep only their text size: their colors come from the theme and their states.
    expect(on.style).toEqual({ fontSize: "l" });
    expect(on.animation).toBe("none");
    expect(resolveWidget(gear, ctx("MOVING")).animation).toBe("pulse");
    expect(resolveWidget(gear, ctx("UP")).text).toBe("UP");
    expect(resolveWidget({ ...gear, states: undefined }, ctx("UP")).text).toBe("GEAR");
  });

  it("shows a button's pressed look while held, its standby look otherwise", () => {
    expect(resolveWidget(flares, ctx("UP"))).toMatchObject({ state: "idle", text: "READY" });
    const held = resolveWidget(flares, ctx("UP"), { pressed: true });
    expect(held).toMatchObject({ state: "pressed", text: "FIRING", color: "#f00" });
  });

  it("defaults the frame color to the standby color, and processing's to the processing color", () => {
    expect(defaultColor("idle")).toBe(themeRef("standby"));
    expect(resolveWidget(flares, ctx("UP")).color).toBe(themeRef("standby"));
    expect(resolveWidget(gear, ctx("MOVING")).color).toBe(themeRef("processing"));
    expect(resolveWidget(gear, ctx("UP")).color).toBe(themeRef("standby"));
  });

  it("gives display widgets their own colors and no frame color", () => {
    const bar: Widget = { id: "b", type: "bar", position: gear.position, style: { background: "#111" } };
    const r = resolveWidget(bar, ctx("UP"));
    expect(r.color).toBeUndefined();
    expect(r.style).toEqual({ background: "#111" });
  });

  it("ignores conditions on a button", () => {
    const old = { ...flares, states: { ...flares.states, active: { when: { all: [] } } } } as Widget;
    expect(resolveWidget(old, ctx("UP")).state).toBe("idle");
  });

  it("gives display widgets no states, whatever they have saved", () => {
    const lamp: Widget = { id: "l", type: "indicator", position: gear.position, text: "Gear", states: gear.states };
    const r = resolveWidget(lamp, ctx("DOWN"));
    expect(r.state).toBe("idle");
    expect(r.text).toBe("Gear");
  });

  it("lights an indicator from its binding", () => {
    const lamp: Widget = { id: "l", type: "indicator", position: gear.position, binding: { section: "vehicle", path: "landed" } };
    expect(resolveWidget(lamp, ctxWith({ vehicle: { landed: true } })).lit).toBe(true);
    expect(resolveWidget(lamp, ctxWith({ vehicle: { landed: false } })).lit).toBe(false);
    expect(resolveWidget(lamp, ctxWith({})).lit).toBe(false);
    expect(resolveWidget(gear, ctx("DOWN")).lit).toBeUndefined();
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

  it("is inert only in a dimmed group, keeping its own state", () => {
    expect(resolveWidget(gear, ctx("DOWN")).inert).toBe(false);
    const inGroup = resolveWidget(gear, ctx("DOWN"), { groupDisabled: true });
    expect(inGroup.state).toBe("active");
    expect(inGroup.inert).toBe(true);
  });

  it("keeps using old data: staleness isn't judged per widget", () => {
    expect(resolveWidget(gear, ctx("DOWN", 60_000)).state).toBe("active");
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

  it("shows a forced state with its look, whatever the conditions say", () => {
    const forced = resolveWidget(gear, ctx("UP"), { forced: "active" });
    expect(forced.state).toBe("active");
    expect(forced.color).toBe("#0f0");
    expect(resolveWidget(flares, ctx("UP"), { forced: "pressed" }).text).toBe("FIRING");
  });

  it("ignores a forced state the type doesn't have", () => {
    expect(resolveWidget(flares, ctx("UP"), { forced: "active" }).state).toBe("idle");
    expect(resolveWidget(gear, ctx("DOWN"), { forced: "pressed" }).state).toBe("active");
  });
});

describe("pending after press", () => {
  it("shows processing until a condition changes", () => {
    const before = ctx("UP");
    const pending = startPending(gear, before)!;
    expect(pending.until).toBe(NOW + 3000);
    expect(resolveWidget(gear, before, { pending }).state).toBe("processing");
    const moved = ctx("DOWN");
    expect(isPendingOver(pending, gear, moved)).toBe(true);
    expect(resolveWidget(gear, moved, { pending }).state).toBe("active");
  });

  it("ends after the timeout", () => {
    const pending = startPending(gear, ctx("UP"))!;
    const later = { ...ctx("UP"), now: NOW + 3000 };
    expect(resolveWidget(gear, later, { pending }).state).toBe("idle");
  });

  it("needs a timeout, and only toggles have one", () => {
    expect(startPending({ ...gear, states: { ...gear.states, pendingTimeoutMs: undefined } }, ctx("UP"))).toBeUndefined();
    expect(startPending({ ...flares, states: { pendingTimeoutMs: 3000 } }, ctx("UP"))).toBeUndefined();
  });

  it("signs every toggle state condition", () => {
    expect(stateSignature(gear, ctx("DOWN"))).toBe("01");
    expect(stateSignature({ ...gear, states: undefined }, ctx("DOWN"))).toBe("");
    expect(stateSignature(flares, ctx("DOWN"))).toBe("");
  });
});
