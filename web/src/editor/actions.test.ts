import { describe, expect, it } from "vitest";
import type { Layout, Widget } from "../layout/types";
import { actionOfKind, actionProblems, layoutGameActions, layoutKeys } from "./actions";

const keys = new Set(["c", "n", "lalt", "lctrl", "lshift", "rshift"]);

describe("actionOfKind", () => {
  it("keeps the keys when the kind changes", () => {
    const tap = { kind: "tap" as const, keys: { modifiers: ["lalt" as const], key: "c" } };
    expect(actionOfKind("hold", tap)).toEqual({ kind: "hold", keys: tap.keys });
    expect(actionOfKind("longPress", tap)).toEqual({ kind: "longPress", tap: tap.keys, long: { modifiers: [], key: "" }, thresholdMs: 500 });
    expect(actionOfKind("sequence", tap)).toEqual({ kind: "sequence", steps: [{ keys: tap.keys, delayMs: 0 }] });
    expect(actionOfKind("tap")).toEqual({ kind: "tap", keys: { modifiers: [], key: "" } });
  });

  it("keeps the game action between a button's own and a sequence's", () => {
    const eject = { kind: "scAction" as const, action: "v_eject" };
    const sequence = { kind: "sequence" as const, steps: [{ action: "v_eject", delayMs: 0 }] };
    expect(actionOfKind("sequence", eject)).toEqual(sequence);
    expect(actionOfKind("scAction", sequence)).toEqual({ ...eject, confirm: { mode: "hold" } });
    expect(actionOfKind("tap", sequence)).toEqual({ kind: "tap", keys: { modifiers: [], key: "" } });
  });
});

describe("actionProblems", () => {
  it("accepts a valid action", () => {
    expect(actionProblems({ kind: "tap", keys: { modifiers: ["lalt"], key: "c" }, durationMs: 100 }, keys)).toEqual([]);
    expect(actionProblems({ kind: "scAction", action: "v_lights", holdMs: 500, confirm: { mode: "hold" } }, keys)).toEqual([]);
  });

  it("flags what the PC would refuse", () => {
    expect(actionProblems({ kind: "tap", keys: { modifiers: [], key: "" } }, keys)).toEqual(["Key: no key is set."]);
    expect(actionProblems({ kind: "hold", keys: { modifiers: [], key: "zz" } }, keys)).toEqual(['Key: unknown key "zz".']);
    expect(actionProblems({ kind: "hold", keys: { modifiers: [], key: "sc_e05d" } }, keys)).toEqual([]);
    expect(actionProblems({ kind: "hold", keys: { modifiers: [], key: "sc_80" } }, keys)).toEqual(['Key: unknown key "sc_80".']);
    expect(actionProblems({ kind: "hold", keys: { modifiers: ["lalt", "lctrl", "lshift", "rshift"], key: "c" } }, keys)).toEqual(["Key: at most 3 modifiers."]);
    expect(actionProblems({ kind: "tap", keys: { modifiers: [], key: "c" }, durationMs: 6000 }, keys)).toEqual(["Duration must be between 0 and 5000 ms."]);
    expect(actionProblems({ kind: "longPress", tap: { modifiers: [], key: "c" }, long: { modifiers: [], key: "n" }, thresholdMs: 50 }, keys)).toEqual([
      "Long press after must be between 100 and 5000 ms.",
    ]);
    expect(actionProblems({ kind: "sequence", steps: [] }, keys)).toEqual(["A sequence needs at least one step."]);
    expect(actionProblems({ kind: "sequence", steps: [{ keys: { modifiers: [], key: "c" }, delayMs: 20_000 }] }, keys)).toEqual([
      "Step 1 delay must be between 0 and 10000 ms.",
    ]);
    expect(actionProblems({ kind: "scAction", action: "" }, keys)).toEqual(["No action is chosen."]);
    const pair = { kind: "scAction" as const, action: "v_lights_on", offAction: "v_lights_off" };
    expect(actionProblems(pair, keys, true)).toEqual([]);
    expect(actionProblems({ ...pair, onWhen: { ref: { section: "vehicle", path: "state.lights_enabled" }, op: "truthy" } }, keys)).toEqual([]);
    expect(actionProblems(pair, keys)).toEqual(["Nothing says when it's on, so its other action is never sent."]);
    expect(actionProblems({ ...pair, offAction: "" }, keys, true)).toEqual(["While it's on: No action is chosen."]);
    expect(actionProblems({ kind: "scAction", action: "v lights" }, keys)).toEqual(['"v lights" isn\'t a Star Citizen action.']);
    expect(actionProblems({ kind: "scAction", action: "v_lights", holdMs: 0, confirm: { mode: "tap", ms: 100 } }, keys)).toEqual([
      "Held for must be between 1 and 5000 ms.",
      "The time to confirm must be between 300 and 10000 ms.",
    ]);
  });

  it("checks a sequence's game actions like a button's", () => {
    const steps = [{ action: "v_set_guns_mode", delayMs: 500 }, { action: "", delayMs: 0 }, { action: "v_lights", holdMs: 9000, delayMs: 0 }];
    expect(actionProblems({ kind: "sequence", steps }, keys)).toEqual(["Step 2: No action is chosen.", "Step 3: Held for must be between 1 and 5000 ms."]);
  });

  it("doesn't judge key names before they have loaded", () => {
    expect(actionProblems({ kind: "hold", keys: { modifiers: [], key: "zz" } }, null)).toEqual([]);
  });
});

describe("layoutKeys", () => {
  const position = { x: 0, y: 0, w: 1, h: 1 };
  const layout = (...widgets: unknown[]): Layout => ({
    id: "l",
    version: 2,
    name: "L",
    grid: { columns: 4, rows: 1, gap: 8 },
    pages: [{ id: "p", name: "P", groups: [], widgets: widgets as Widget[] }],
  });
  const button = (id: string, action: unknown) => ({ id, kind: "touch-button", label: id, position, action });

  it("lists every key once, from every part of an action", () => {
    const tapC = { modifiers: ["lalt"], key: "c" };
    expect(
      layoutKeys(
        layout(
          button("a", { kind: "tap", keys: tapC }),
          button("b", { kind: "longPress", tap: tapC, long: { modifiers: [], key: "n" }, thresholdMs: 500 }),
          button("c", { kind: "sequence", steps: [{ keys: { modifiers: [], key: "sc_e05b" }, delayMs: 0 }, { keys: { modifiers: [], key: "enter" }, delayMs: 0 }] }),
          { id: "r", kind: "rocker", position, switches: [{ label: "ENG", action: { kind: "hold", keys: { modifiers: [], key: "w" } } }] },
          { id: "plain", kind: "label", text: "Hi", position },
        ),
      ),
    ).toEqual(["LAlt + C", "N", "MetaLeft", "enter", "W"]);
  });

  it("lists game actions apart, the ones that can't be undone first", () => {
    const buttons = layout(
      button("a", { kind: "scAction", action: "v_lights" }),
      button("b", { kind: "scAction", action: "v_eject" }),
      button("c", { kind: "scAction", action: "v_lights" }),
      button("d", { kind: "scAction", action: "" }),
      button("f", { kind: "sequence", steps: [{ action: "v_set_guns_mode", delayMs: 0 }, { keys: { modifiers: [], key: "c" }, delayMs: 0 }] }),
      button("e", { kind: "tap", keys: { modifiers: [], key: "n" } }),
    );
    expect(layoutGameActions(buttons)).toEqual(["Eject (can't be undone)", "Lights", "Set guns mode"]);
    expect(layoutKeys(buttons)).toEqual(["C", "N"]);
  });

  it("copes with actions that have parts missing", () => {
    expect(layoutKeys(layout(button("a", { kind: "tap" }), button("b", { kind: "sequence" }), button("c", { kind: "hold", keys: { key: "x" } })))).toEqual(["X"]);
  });
});
