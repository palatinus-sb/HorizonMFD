import { describe, expect, it } from "vitest";
import { normalizeLayout } from "../layout/normalize";
import { ctxWith, NOW } from "../layout/testing";
import { themeRef } from "../layout/theme";
import type { Annunciator, ApKey, Condition, EdgeLamp, Gauge, Label, LitKey, Lcd, Memo, Rocker, SplitButton, Toggle, TouchButton, Widget } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { trackGradient } from "./gauge";
import { actionOf, isPendingOver, KINDS, kindOf, layoutUsesImage, resolveWidget, startPending, upgradeWidget, widgetActions, widgetName } from "./registry";

const SAMPLES = import.meta.glob<{ pages: { widgets: unknown[] }[] }>("../../../server/src/HorizonMFD.Core/Layouts/Samples/*.json", { import: "default", eager: true });

const position = { x: 0, y: 0, w: 1, h: 1 };
const ref = (path: string) => ({ section: "vehicle", path });
const is = (path: string, value: string): Condition => ({ ref: ref(path), op: "==", value });
const vehicle = (data: Record<string, unknown>, now = NOW): ValueContext => ctxWith({ vehicle: data }, 0, now);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const resolve = (w: Widget, ctx: ValueContext, o = {}) => resolveWidget(w, ctx, o) as any;

describe("the registry", () => {
  it("gives every kind what the palette and viewer need", () => {
    for (const [kind, def] of Object.entries(KINDS)) {
      expect(def.kind).toBe(kind);
      expect(def.Renderer).toBeTypeOf("function");
      // A new one resolves without telemetry (an LCD's backlight is on without a condition).
      const widget = { id: "w", kind, position, ...def.create() } as Widget;
      expect(kindOf(widget).resolve(widget, vehicle({}), {}).state).toBe(kind === "lcd" ? "active" : "idle");
    }
  });

  it("lets every kind with text take a font, all but the dot-matrix LCD", () => {
    const texted = Object.entries(KINDS).filter(([, def]) => def.text).map(([kind]) => kind);
    expect(texted.sort()).toEqual(Object.keys(KINDS).filter((k) => k !== "lcd").sort());
    expect(KINDS.memo.text).toBe("mono");
  });

  it("loads every bundled sample layout with nothing skipped", () => {
    expect(Object.keys(SAMPLES)).not.toHaveLength(0);
    for (const [file, sample] of Object.entries(SAMPLES)) {
      const { layout, warnings } = normalizeLayout(sample);
      expect(warnings, file).toEqual([]);
      expect(layout.pages.flatMap((p) => p.widgets), file).toHaveLength(sample.pages.flatMap((p) => p.widgets).length);
    }
  });

  it("names a widget by its label, else its id", () => {
    expect(widgetName({ id: "w", kind: "edge-lamp", position, label: "GEAR\nDOWN" })).toBe("GEAR");
    expect(widgetName({ id: "w", kind: "icon-lamp", position })).toBe("w");
  });

  it("finds the images widgets show", () => {
    const layout = {
      id: "l",
      version: 2,
      name: "L",
      grid: { columns: 2, rows: 1, gap: 8 },
      pages: [{ id: "p", name: "P", groups: [], widgets: [{ id: "a", kind: "touch-button", label: "A", position, icon: { image: "a.png" } } as Widget] }],
    };
    expect(layoutUsesImage(layout, "a.png")).toBe(true);
    expect(layoutUsesImage(layout, "b.png")).toBe(false);
  });
});

describe("touch buttons", () => {
  const flares: TouchButton = { id: "f", kind: "touch-button", position, label: "FLARES {vehicle.count}", color: "#00f", pressedColor: "#f00" };

  it("are pressed while held, in their held color", () => {
    expect(resolve(flares, vehicle({ count: 4 }))).toMatchObject({ state: "idle", color: "#00f", label: "FLARES 4" });
    expect(resolve(flares, vehicle({}), { pressed: true })).toMatchObject({ state: "pressed", color: "#f00" });
  });

  it("frame in the theme's standby color by default", () => {
    expect(resolve({ ...flares, color: undefined, pressedColor: undefined }, vehicle({}), { pressed: true }).color).toBe(themeRef("active"));
  });
});

describe("touch buttons with an in-game state", () => {
  const gear: TouchButton = {
    id: "gear",
    kind: "touch-button",
    position,
    label: "GEAR",
    sublabel: "UP",
    pendingTimeoutMs: 3000,
    processing: { when: is("gear", "MOVING"), label: "MOVING…", animation: "pulse" },
    active: { when: is("gear", "DOWN"), sublabel: "DOWN", color: "#0f0" },
  };

  it("pick processing, then active, then standby, with each state's look", () => {
    expect(resolve(gear, vehicle({ gear: "MOVING" }))).toMatchObject({ state: "processing", label: "MOVING…", sublabel: "UP", animation: "pulse", color: themeRef("processing") });
    expect(resolve(gear, vehicle({ gear: "DOWN" }))).toMatchObject({ state: "active", label: "GEAR", sublabel: "DOWN", color: "#0f0" });
    expect(resolve(gear, vehicle({ gear: "UP" }))).toMatchObject({ state: "idle", sublabel: "UP", color: themeRef("standby") });
  });

  it("are pressed while held, whatever the game says", () => {
    expect(resolve(gear, vehicle({ gear: "DOWN" }), { pressed: true }).state).toBe("pressed");
  });

  it("show a state the editor forces", () => {
    expect(resolve(gear, vehicle({ gear: "UP" }), { forced: "active" }).state).toBe("active");
    expect(resolve(gear, vehicle({ gear: "UP" }), { forced: "pressed" }).state).toBe("pressed");
  });

  it("show processing after a press until a condition changes or the timeout", () => {
    const pending = startPending(gear, vehicle({ gear: "UP" }))!;
    expect(pending.until).toBe(NOW + 3000);
    expect(resolve(gear, vehicle({ gear: "UP" }), { pending }).state).toBe("processing");
    expect(isPendingOver(pending, gear, vehicle({ gear: "UP" }))).toBe(false);
    expect(isPendingOver(pending, gear, vehicle({ gear: "MOVING" }))).toBe(true);
    expect(isPendingOver(pending, gear, vehicle({ gear: "UP" }, NOW + 3000))).toBe(true);
  });

  it("have no pending window without a timeout", () => {
    expect(startPending({ ...gear, pendingTimeoutMs: undefined }, vehicle({}))).toBeUndefined();
    expect(startPending({ id: "b", kind: "touch-button", position, label: "B" }, vehicle({}))).toBeUndefined();
  });

  it("are plain push buttons without conditions", () => {
    const plain: TouchButton = { id: "b", kind: "touch-button", position, label: "B" };
    expect(resolve(plain, vehicle({ gear: "DOWN" })).state).toBe("idle");
    expect(resolve(plain, vehicle({}), { pressed: true }).state).toBe("pressed");
  });
});

describe("toggles", () => {
  const lights: Toggle = { id: "c", kind: "toggle", position, label: "LIGHTS", on: is("lights", "ON"), pendingTimeoutMs: 2000 };

  it("are on by their condition, white when on and red when off", () => {
    expect(resolve(lights, vehicle({ lights: "ON" }))).toMatchObject({ state: "active", on: true, color: themeRef("text"), label: "LIGHTS" });
    expect(resolve(lights, vehicle({ lights: "OFF" }))).toMatchObject({ state: "idle", on: false, color: themeRef("rejected") });
    expect(resolve({ ...lights, color: "#0f0", offColor: "#333" }, vehicle({ lights: "OFF" })).color).toBe("#333");
  });

  it("look the same while held", () => {
    const ctx = vehicle({ lights: "ON" });
    expect(resolve(lights, ctx, { pressed: true })).toEqual(resolve(lights, ctx));
    expect(KINDS.toggle.states).not.toContain("pressed");
  });

  it("show processing by their condition, on the side the game says", () => {
    const gear = { ...lights, processing: is("gear", "MOVING") };
    // The cell itself never animates: only the square does.
    expect(resolve(gear, vehicle({ lights: "ON", gear: "MOVING" }))).toMatchObject({ state: "processing", on: true, color: themeRef("processing"), animation: "none" });
    expect(resolve(gear, vehicle({ lights: "ON", gear: "DOWN" })).state).toBe("active");
    const pending = startPending(gear, vehicle({ lights: "OFF", gear: "DOWN" }))!;
    expect(isPendingOver(pending, gear, vehicle({ lights: "OFF", gear: "MOVING" }))).toBe(true);
  });

  it("show processing after a press until the game changes or the timeout", () => {
    const pending = startPending(lights, vehicle({ lights: "OFF" }))!;
    expect(resolve(lights, vehicle({ lights: "OFF" }), { pending })).toMatchObject({ state: "processing", on: false, color: themeRef("processing") });
    expect(isPendingOver(pending, lights, vehicle({ lights: "ON" }))).toBe(true);
    expect(isPendingOver(pending, lights, vehicle({ lights: "OFF" }, NOW + 2000))).toBe(true);
  });

  it("show the editor's previewed state", () => {
    expect(resolve(lights, vehicle({ lights: "OFF" }), { forced: "active" }).on).toBe(true);
    expect(resolve(lights, vehicle({ lights: "ON" }), { forced: "idle" }).on).toBe(false);
  });

  it("send their action", () => {
    const action = { kind: "tap" as const, keys: { modifiers: [], key: "l" } };
    expect(actionOf({ ...lights, action })).toEqual(action);
  });
});

describe("split-legend pushbuttons", () => {
  const qt: SplitButton = {
    id: "qt",
    kind: "split-button",
    position,
    top: { text: "FAULT", blinkWhen: is("qt", "SPOOLING"), litWhen: is("fault", "YES") },
    bottom: { text: "ON", litWhen: { any: [is("qt", "ON"), is("qt", "SPOOLING")] }, litWhileHeld: true },
  };

  it("light each legend on its own: the lower one can shine while the upper one blinks", () => {
    const spooling = resolve(qt, vehicle({ qt: "SPOOLING" }));
    expect(spooling.top).toEqual({ text: "FAULT", color: themeRef("processing"), lit: true, blink: true });
    expect(spooling.bottom).toEqual({ text: "ON", color: themeRef("active"), lit: true, blink: false });
    const off = resolve(qt, vehicle({ qt: "OFF" }));
    expect(off.top.lit).toBe(false);
    expect(off.bottom.lit).toBe(false);
  });

  it("blink rather than shine when both conditions match", () => {
    expect(resolve(qt, vehicle({ qt: "SPOOLING", fault: "YES" })).top).toMatchObject({ lit: true, blink: true });
    expect(resolve(qt, vehicle({ qt: "OFF", fault: "YES" })).top).toMatchObject({ lit: true, blink: false });
  });

  it("light only the legends that ask for it while held", () => {
    const held = resolve(qt, vehicle({ qt: "OFF" }), { pressed: true });
    expect(held.state).toBe("pressed");
    expect(held.bottom).toMatchObject({ lit: true, blink: false });
    expect(held.top.lit).toBe(false);
  });

  it("blink each legend after a press until its own time or conditions run out", () => {
    const w: SplitButton = { ...qt, top: { ...qt.top, pendingMs: 2000 }, bottom: { ...qt.bottom, pendingMs: 5000 } };
    const pending = startPending(w, vehicle({ qt: "OFF" }))!;
    expect(pending.until).toBe(NOW + 5000);
    const both = resolve(w, vehicle({ qt: "OFF" }), { pending });
    expect([both.top.blink, both.bottom.blink]).toEqual([true, true]);
    // The upper legend's time is up; the lower one still blinks.
    const later = resolve(w, vehicle({ qt: "OFF" }, NOW + 3000), { pending });
    expect([later.top.blink, later.bottom.blink]).toEqual([false, true]);
    expect(isPendingOver(pending, w, vehicle({ qt: "OFF" }, NOW + 3000))).toBe(false);
    // The lower legend's condition changed: it shows that instead, and the press is over.
    const on = resolve(w, vehicle({ qt: "ON" }, NOW + 3000), { pending });
    expect(on.bottom).toMatchObject({ lit: true, blink: false });
    expect(isPendingOver(pending, w, vehicle({ qt: "ON" }, NOW + 3000))).toBe(true);
  });

  it("light steadily after a press when asked to, legend by legend, but still blink by a condition", () => {
    const w: SplitButton = { ...qt, top: { ...qt.top, pendingMs: 2000 }, bottom: { ...qt.bottom, pendingMs: 2000, pendingSteady: true } };
    const pending = startPending(w, vehicle({ qt: "OFF" }))!;
    const shown = resolve(w, vehicle({ qt: "OFF" }), { pending });
    expect(shown.top).toMatchObject({ lit: true, blink: true });
    expect(shown.bottom).toMatchObject({ lit: true, blink: false });
    const steadyTop: SplitButton = { ...w, top: { ...w.top, pendingSteady: true } };
    expect(resolve(steadyTop, vehicle({ qt: "SPOOLING" })).top).toMatchObject({ lit: true, blink: true });
  });

  it("load the button-wide steady flag onto both legends", () => {
    const old = { ...qt, steadyProcessing: true };
    const upgraded = upgradeWidget(old) as SplitButton;
    expect(upgraded).not.toHaveProperty("steadyProcessing");
    expect([upgraded.top.pendingSteady, upgraded.bottom.pendingSteady]).toEqual([true, true]);
  });

  it("have no pending window without a pending time", () => {
    expect(startPending(qt, vehicle({}))).toBeUndefined();
  });

  it("load the older shape (button-wide active and processing) as two lamps", () => {
    const old = {
      id: "o",
      kind: "split-button",
      position,
      top: { text: "FAULT", blink: true },
      bottom: { text: "ON" },
      activeWhen: is("qt", "ON"),
      processingWhen: is("qt", "SPOOLING"),
      pendingTimeoutMs: 3000,
    };
    expect(upgradeWidget(old)).toEqual({
      id: "o",
      kind: "split-button",
      position,
      top: { text: "FAULT", blinkWhen: is("qt", "SPOOLING"), pendingMs: 3000 },
      bottom: { text: "ON", litWhen: is("qt", "ON"), litWhileHeld: true },
    });
    const ownWhen = { ...old, top: { text: "AVAIL", when: is("p", "1") }, activeWhen: undefined, processingWhen: undefined, pendingTimeoutMs: undefined };
    expect(upgradeWidget(ownWhen)).toMatchObject({ top: { text: "AVAIL", litWhen: is("p", "1") } });
  });
});

describe("labels", () => {
  const label: Label = { id: "l", kind: "label", position, text: "SHIP {vehicle.name}" };

  it("show their text with placeholders filled in", () => {
    expect(resolve(label, vehicle({ name: "Cutlass" })).text).toBe("SHIP Cutlass");
  });

  it("show a value instead, written with its format", () => {
    const gear: Label = { ...label, source: { ...ref("gear"), format: { enumLabels: { DEPLOYED: "DOWN" } } } };
    expect(resolve(gear, vehicle({ gear: "DEPLOYED" })).text).toBe("DOWN");
    const speed: Label = { ...label, source: { ...ref("spd"), format: { decimals: 0, unit: "m/s" } } };
    expect(resolve(speed, vehicle({ spd: 212.4 })).text).toBe("212m/s");
    expect(resolve(speed, vehicle({})).text).toBe("—");
  });

  it("are colored by their color, else the theme's text", () => {
    expect(resolve({ ...label, color: "#f00" }, vehicle({})).color).toBe("#f00");
    expect(resolve(label, vehicle({})).color).toBeUndefined();
  });
});

describe("lamps", () => {
  const lamp: EdgeLamp = { id: "l", kind: "edge-lamp", position, label: "GEAR", lit: is("gear", "VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED") };

  it("light by their condition, not by the value being set", () => {
    expect(resolve(lamp, vehicle({ gear: "VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED" })).lit).toBe(true);
    expect(resolve(lamp, vehicle({ gear: "VEHICLE_COMPONENT_DEPLOYMENT_STATE_UNSPECIFIED" })).lit).toBe(false);
    expect(resolve({ ...lamp, lit: undefined }, vehicle({ gear: "x" })).lit).toBe(false);
  });

  it("share their text when unlit unless the unlit look has its own", () => {
    const down = vehicle({ gear: "VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED" });
    const up = vehicle({ gear: "x" });
    const sub = { ...lamp, sublabel: "DOWN" };
    expect(resolve(sub, up)).toMatchObject({ state: "idle", lit: false, label: "GEAR", sublabel: "DOWN", unlitColor: undefined });
    const own: EdgeLamp = { ...sub, unlit: { sublabel: "UP", color: "#123" } };
    expect(resolve(own, up)).toMatchObject({ state: "idle", label: "GEAR", sublabel: "UP", unlitColor: "#123" });
    expect(resolve(own, down)).toMatchObject({ state: "active", lit: true, label: "GEAR", sublabel: "DOWN" });
    expect(resolve({ ...own, unlit: { sublabel: "" } }, up).sublabel).toBe("");
  });

  it("show the editor's previewed state whatever the condition says", () => {
    expect(resolve(lamp, vehicle({ gear: "x" }), { forced: "active" })).toMatchObject({ state: "active", lit: true });
    expect(resolve(lamp, vehicle({ gear: "VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED" }), { forced: "idle" })).toMatchObject({ state: "idle", lit: false });
    for (const kind of ["edge-lamp", "hud-tag", "icon-lamp", "lcd"] as const) expect(KINDS[kind].states).toEqual(["idle", "active"]);
  });

  it("glow in the theme's active color by default", () => {
    expect(resolve(lamp, vehicle({})).color).toBe(themeRef("active"));
    expect(resolve({ ...lamp, color: "#abc" }, vehicle({})).color).toBe("#abc");
  });

  it("annunciators read the level from their field, off without data", () => {
    const shld: Annunciator = { id: "s", kind: "annunciator", position, label: "SHLD", source: ref("ann.shld") };
    expect(resolve(shld, vehicle({ ann: { shld: "ANNUNCIATOR_STATE_MINOR_FLASHING" } })).level).toEqual({ level: "caution", flashing: true });
    expect(resolve(shld, vehicle({})).level).toEqual({ level: "off", flashing: false });
    expect(resolve({ ...shld, source: undefined }, vehicle({})).level).toEqual({ level: "off", flashing: false });
  });

  it("memos show the lines whose condition matches, in order", () => {
    const memo: Memo = {
      id: "m",
      kind: "memo",
      position,
      lines: [
        { text: "PARK BRK", when: { ref: ref("brake"), op: "truthy" } },
        { text: "SEAT BELTS" },
        { text: "QT {vehicle.qt:0}", when: { ref: ref("qt"), op: ">", value: 0 }, color: "#ffb000" },
      ],
    };
    expect(resolve(memo, vehicle({ brake: true, qt: 42.4 })).lines).toEqual([
      { text: "PARK BRK", color: themeRef("active") },
      { text: "SEAT BELTS", color: themeRef("active") },
      { text: "QT 42", color: "#ffb000" },
    ]);
    expect(resolve(memo, vehicle({ brake: false, qt: 0 })).lines.map((l: { text: string }) => l.text)).toEqual(["SEAT BELTS"]);
  });

  it("LCDs fill in both lines and keep the backlight on without a condition", () => {
    const lcd: Lcd = { id: "d", kind: "lcd", position, lines: ["GEAR        DOWN", "QT {vehicle.qt:0}"] };
    expect(resolve(lcd, vehicle({ qt: 7 }))).toMatchObject({ lit: true, lines: ["GEAR        DOWN", "QT 7"] });
    expect(resolve({ ...lcd, lit: { ref: ref("power"), op: "truthy" } }, vehicle({ power: false })).lit).toBe(false);
    const qt = { ...ref("qt"), format: { decimals: 0, unit: "%" } };
    expect(resolve({ ...lcd, values: [null, qt] }, vehicle({ qt: 87 })).values).toEqual(["", "87%"]);
    expect(upgradeWidget({ ...lcd, values: ["A", "B"] } as unknown as Lcd)).not.toHaveProperty("values");
    expect(upgradeWidget({ ...lcd, values: [null, qt] })).toHaveProperty("values", [null, qt]);
  });

  it("LCDs show their own lines with the backlight off, else the same ones", () => {
    const lcd: Lcd = { id: "d", kind: "lcd", position, lines: ["GEAR", "QT"], unlit: { lines: ["OFF", null], color: "#223" } };
    expect(resolve(lcd, vehicle({}))).toMatchObject({ state: "active", lit: true, lines: ["GEAR", "QT"] });
    expect(resolve(lcd, vehicle({}), { forced: "idle" })).toMatchObject({ state: "idle", lit: false, lines: ["OFF", "QT"], unlitColor: "#223" });
  });
});

describe("gauges", () => {
  const fuel: Gauge = {
    id: "g",
    kind: "gauge",
    position,
    orientation: "horizontal",
    label: "FUEL",
    value: { ...ref("fuel"), range: { min: 0, max: 200 }, zones: [{ from: 0, to: 20, color: "red" }], format: { unit: "L" } },
  };

  it("fill by the value's place in its range, in the body color, the zone's over it", () => {
    expect(resolve(fuel, vehicle({ fuel: 50 }))).toMatchObject({ fraction: 0.25, value: "50L", color: themeRef("active") });
    expect(resolve({ ...fuel, color: "#abc" }, vehicle({ fuel: 50 })).color).toBe("#abc");
    expect(resolve({ ...fuel, color: "#abc" }, vehicle({ fuel: 10 })).color).toBe("red");
  });

  it("color the body by the first matching rule, over the zones and the body color", () => {
    const ruled: Gauge = {
      ...fuel,
      color: "#abc",
      colorWhen: [{ when: is("mode", "SCM"), color: "orange" }, { when: { ref: ref("boost"), op: "truthy" }, color: "blue" }, { color: "never" }],
    };
    expect(resolve(ruled, vehicle({ fuel: 10, mode: "SCM", boost: true })).color).toBe("orange");
    expect(resolve(ruled, vehicle({ fuel: 10, mode: "NAV", boost: true })).color).toBe("blue");
    expect(resolve(ruled, vehicle({ fuel: 10, mode: "NAV" })).color).toBe("red");
    expect(resolve(ruled, vehicle({ fuel: 50, mode: "NAV" })).color).toBe("#abc");
  });

  it("paint the caps at the ends of the track", () => {
    expect(trackGradient("to right", { color: "green", percent: 10 }, { color: "red", percent: 15 })).toBe("linear-gradient(to right, green 0 10%, var(--widget-color) 10% 85%, red 85% 100%)");
    expect(trackGradient("to top", undefined, undefined)).toBe("linear-gradient(to top, var(--widget-color) 0% 100%)");
    expect(trackGradient("to right", { color: "green", percent: 90 }, undefined)).toContain("green 0 50%");
  });

  it("load saved bars and dial gauges", () => {
    const layout = (widgets: unknown[]) => normalizeLayout({ id: "x", version: 2, name: "X", grid: { columns: 4, rows: 2 }, pages: [{ widgets }] }).layout.pages[0].widgets;
    const [segmented, plain, dial] = layout([
      { id: "a", kind: "bar", orientation: "vertical", segments: 10, position: { x: 0, y: 0, w: 1, h: 1 } },
      { id: "b", kind: "bar", orientation: "horizontal", position: { x: 1, y: 0, w: 1, h: 1 } },
      { id: "c", kind: "gauge", look: "arc", sweep: 240, ticks: { major: 4 }, position: { x: 2, y: 0, w: 1, h: 1 } },
    ]);
    expect(segmented).toEqual({ id: "a", kind: "gauge", orientation: "vertical", pattern: "lines", position: { x: 0, y: 0, w: 1, h: 1 } });
    expect(plain).toMatchObject({ kind: "gauge", pattern: "solid" });
    expect(dial).toEqual({ id: "c", kind: "gauge", orientation: "horizontal", position: { x: 2, y: 0, w: 1, h: 1 } });
  });
});

describe("physical keys", () => {
  const shields: LitKey = {
    id: "k",
    kind: "lit-key",
    position,
    label: "SHLD",
    pendingTimeoutMs: 2000,
    active: { when: is("shields", "UP"), color: "#0f0" },
    processing: { when: is("shields", "RAISING"), label: "WAIT" },
  };

  it("are held while pressed, then processing, active or standby, like the touch button", () => {
    expect(resolve(shields, vehicle({ shields: "UP" }), { pressed: true }).state).toBe("pressed");
    expect(resolve(shields, vehicle({ shields: "RAISING" }))).toMatchObject({ state: "processing", label: "WAIT", color: themeRef("processing") });
    expect(resolve(shields, vehicle({ shields: "UP" }))).toMatchObject({ state: "active", label: "SHLD", color: "#0f0" });
    expect(resolve(shields, vehicle({ shields: "DOWN" }))).toMatchObject({ state: "idle", color: themeRef("standby"), litLegend: false });
    const pending = startPending(shields, vehicle({ shields: "DOWN" }))!;
    expect(resolve(shields, vehicle({ shields: "DOWN" }), { pending }).state).toBe("processing");
  });

  it("turn from the theme's standby to its active color when on, unless they have their own", () => {
    const on = vehicle({ s: "ON" });
    const active = { when: is("s", "ON") };
    for (const kind of ["touch-button", "lit-key"] as const) {
      const key = { id: "k", kind, position, label: "K", active } as TouchButton | LitKey;
      expect(resolve(key, vehicle({})).color, kind).toBe(themeRef("standby"));
      expect(resolve(key, on), kind).toMatchObject({ state: "active", color: themeRef("active") });
      expect(resolve({ ...key, color: "#123" }, on).color, kind).toBe("#123");
      expect(resolve({ ...key, color: "#123", active: { ...active, color: "#456" } }, on).color, kind).toBe("#456");
    }
  });

  it("look the same held as on", () => {
    const active = { when: is("s", "ON") };
    for (const kind of ["touch-button", "lit-key"] as const) {
      const key = { id: "k", kind, position, label: "K", active } as TouchButton | LitKey;
      const held = (w: TouchButton | LitKey) => resolve(w, vehicle({}), { pressed: true }).color;
      expect(held(key), kind).toBe(themeRef("active"));
      expect(held({ ...key, active: undefined }), kind).toBe(themeRef("active"));
      expect(held({ ...key, color: "#123" }), kind).toBe("#123");
      expect(held({ ...key, color: "#123", active: { ...active, color: "#456" } }), kind).toBe("#456");
    }
    const own: TouchButton = { id: "k", kind: "touch-button", position, label: "K", color: "#123", pressedColor: "#789", active: { ...active, color: "#456" } };
    expect(resolve(own, vehicle({}), { pressed: true }).color).toBe("#789");
  });

  it("light the autopilot key in the theme's active color by default", () => {
    const cmd: ApKey = { id: "a", kind: "ap-key", position, label: "CMD", active: { when: is("ap", "ON") } };
    expect(resolve(cmd, vehicle({ ap: "ON" }))).toMatchObject({ state: "active", color: themeRef("active"), label: "CMD" });
    expect(resolve({ ...cmd, color: "#fff" }, vehicle({ ap: "ON" })).color).toBe("#fff");
  });
});

describe("rocker switches", () => {
  const rocker: Rocker = {
    id: "r",
    kind: "rocker",
    position,
    switches: [
      { label: "ENG", action: { kind: "tap", keys: { modifiers: [], key: "e" } }, active: { when: is("eng", "ON") }, pendingTimeoutMs: 1000 },
      { label: "SENS", action: { kind: "tap", keys: { modifiers: [], key: "s" } }, processing: { when: is("sens", "BOOT") }, armed: true },
    ],
  };

  it("resolve each switch on its own; the widget reports the busiest one", () => {
    const r = resolve(rocker, vehicle({ eng: "ON", sens: "BOOT" }));
    expect(r.switches.map((s: { state: string }) => s.state)).toEqual(["active", "processing"]);
    expect(r.switches[0]).toMatchObject({ label: "ENG", color: themeRef("active"), armed: false });
    expect(r.switches[1]).toMatchObject({ color: themeRef("processing"), armed: true });
    expect(r.state).toBe("processing");
  });

  it("hold only the switch pressed", () => {
    const r = resolve(rocker, vehicle({}), { pressed: true, part: 1 });
    expect(r.switches.map((s: { state: string }) => s.state)).toEqual(["idle", "pressed"]);
  });

  it("send the pressed switch's action, and list both", () => {
    expect(actionOf(rocker, 1)).toEqual(rocker.switches[1].action);
    expect(actionOf(rocker, 5)).toBeUndefined();
    expect(widgetActions(rocker)).toHaveLength(2);
  });

  it("keep a pending press to the switch pressed", () => {
    const pending = startPending(rocker, vehicle({ eng: "OFF" }), 0)!;
    expect(pending.part).toBe(0);
    const r = resolve(rocker, vehicle({ eng: "OFF" }), { pending });
    expect(r.switches.map((s: { state: string }) => s.state)).toEqual(["processing", "idle"]);
    expect(isPendingOver(pending, rocker, vehicle({ eng: "ON" }))).toBe(true);
    // The other switch has no pending time.
    expect(startPending(rocker, vehicle({}), 1)).toBeUndefined();
  });

  it("load the rocker-wide steady flag onto every switch", () => {
    const upgraded = upgradeWidget({ ...rocker, steadyProcessing: true }) as Rocker;
    expect(upgraded).not.toHaveProperty("steadyProcessing");
    expect(upgraded.switches.map((s) => s.steadyProcessing)).toEqual([true, true]);
  });
});

describe("named values", () => {
  const qt = { name: "qt", section: "vehicle", path: "qt", format: { scale: 100, decimals: 0, unit: "%" } };

  it("reach every kind's texts: the widget's own over the layout's", () => {
    const lamp: EdgeLamp = { id: "l", kind: "edge-lamp", position, label: "QT {qt}" };
    const ctx = { ...vehicle({ qt: 0.42 }), values: [qt] };
    expect(resolve(lamp, ctx).label).toBe("QT 42%");
    expect(resolve({ ...lamp, namedValues: [{ ...qt, format: { decimals: 2 } }] }, ctx).label).toBe("QT 0.42");
    expect(resolve({ ...lamp, namedValues: [qt] }, vehicle({ qt: 0.5 })).label).toBe("QT 50%");
  });
});
