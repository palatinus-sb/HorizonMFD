import { describe, expect, it } from "vitest";
import { formatCombo, groupKeys, keyNameOf, recordKey, type Recording, type RecordStep } from "./keyCapture";

describe("keyNameOf", () => {
  it("maps physical keys to Star Citizen names", () => {
    expect(keyNameOf("KeyN")).toBe("n");
    expect(keyNameOf("Digit0")).toBe("0");
    expect(keyNameOf("Numpad1")).toBe("np_1");
    expect(keyNameOf("NumpadDecimal")).toBe("np_period");
    expect(keyNameOf("F12")).toBe("f12");
    expect(keyNameOf("F24")).toBe("f24");
    expect(keyNameOf("AltLeft")).toBe("lalt");
    expect(keyNameOf("PageDown")).toBe("pgdn");
    expect(keyNameOf("Quote")).toBe("apostrophe");
  });

  it("has no name for keys layouts can't send", () => {
    expect(keyNameOf("MetaLeft")).toBeUndefined();
    expect(keyNameOf("F25")).toBeUndefined();
    expect(keyNameOf("IntlBackslash")).toBeUndefined();
  });
});

function play(events: Array<["down" | "up", string]>): RecordStep {
  let step: RecordStep = { recording: { held: [] } };
  for (const [type, code] of events) {
    if ("combo" in step) return step;
    step = recordKey((step as { recording: Recording }).recording, type, code);
  }
  return step;
}

describe("recordKey", () => {
  it("records a key with the modifiers held", () => {
    expect(play([["down", "AltLeft"], ["down", "KeyC"]])).toEqual({ combo: { modifiers: ["lalt"], key: "c" } });
    expect(play([["down", "ShiftRight"], ["down", "ControlLeft"], ["down", "F1"]])).toEqual({ combo: { modifiers: ["lctrl", "rshift"], key: "f1" } });
  });

  it("records a modifier on its own when it is let go", () => {
    expect(play([["down", "AltLeft"], ["up", "AltLeft"]])).toEqual({ combo: { modifiers: [], key: "lalt" } });
    expect(play([["down", "ControlLeft"], ["down", "AltLeft"], ["down", "AltLeft"], ["up", "AltLeft"]])).toEqual({ combo: { modifiers: ["lctrl"], key: "lalt" } });
  });

  it("ignores keys without a name and stray key-ups", () => {
    expect(play([["down", "MetaLeft"], ["up", "KeyA"], ["up", "AltLeft"]])).toEqual({ recording: { held: [] } });
  });
});

describe("groupKeys", () => {
  it("groups and sorts key names naturally", () => {
    expect(groupKeys(["f10", "b", "f2", "np_1", "lalt", "space", "1", "a"])).toEqual([
      { label: "Letters", keys: ["a", "b"] },
      { label: "Digits", keys: ["1"] },
      { label: "Function keys", keys: ["f2", "f10"] },
      { label: "Numpad", keys: ["np_1"] },
      { label: "Modifiers", keys: ["lalt"] },
      { label: "Other", keys: ["space"] },
    ]);
  });
});

describe("formatCombo", () => {
  it("reads like the game's keybind menu", () => {
    expect(formatCombo({ modifiers: ["lshift", "lalt"], key: "c" })).toBe("LAlt + LShift + C");
    expect(formatCombo({ modifiers: [], key: "np_1" })).toBe("np_1");
    expect(formatCombo(undefined)).toBe("—");
  });
});
