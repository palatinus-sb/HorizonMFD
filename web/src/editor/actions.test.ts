import { describe, expect, it } from "vitest";
import { actionOfKind, actionProblems } from "./actions";

const keys = new Set(["c", "n", "lalt", "lctrl", "lshift", "rshift"]);

describe("actionOfKind", () => {
  it("keeps the keys when the kind changes", () => {
    const tap = { kind: "tap" as const, keys: { modifiers: ["lalt" as const], key: "c" } };
    expect(actionOfKind("hold", tap)).toEqual({ kind: "hold", keys: tap.keys });
    expect(actionOfKind("longPress", tap)).toEqual({ kind: "longPress", tap: tap.keys, long: { modifiers: [], key: "" }, thresholdMs: 500 });
    expect(actionOfKind("sequence", tap)).toEqual({ kind: "sequence", steps: [{ keys: tap.keys, delayMs: 0 }] });
    expect(actionOfKind("tap")).toEqual({ kind: "tap", keys: { modifiers: [], key: "" } });
  });
});

describe("actionProblems", () => {
  it("accepts a valid action", () => {
    expect(actionProblems({ kind: "tap", keys: { modifiers: ["lalt"], key: "c" }, durationMs: 100 }, keys)).toEqual([]);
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
    expect(actionProblems({ kind: "scAction", action: "v_toggle" }, keys)).toHaveLength(1);
  });

  it("doesn't judge key names before they have loaded", () => {
    expect(actionProblems({ kind: "hold", keys: { modifiers: [], key: "zz" } }, null)).toEqual([]);
  });
});
