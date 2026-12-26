import { describe, expect, it } from "vitest";
import { formatCombo, groupKeys, keyLabel, keyNameOf, recordKey, type RecordStep } from "./keyCapture";
import { isRawKey, RAW_SCAN_CODES, rawKeyName, sendsSystemKey } from "./scanCodes";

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
    expect(keyNameOf("IntlBackslash")).toBe("oem_102");
  });

  it("names keys without a Star Citizen name by scan code", () => {
    expect(keyNameOf("IntlRo")).toBe("sc_73");
    expect(keyNameOf("MetaLeft")).toBe("sc_e05b");
    expect(keyNameOf("ContextMenu")).toBe("sc_e05d");
    expect(keyNameOf("NumpadEqual")).toBe("sc_59");
  });

  it("has no name for keys that can't be sent", () => {
    expect(keyNameOf("F25")).toBeUndefined();
    expect(keyNameOf("Pause")).toBeUndefined();
    expect(keyNameOf("Sleep")).toBeUndefined();
    expect(keyNameOf("Unidentified")).toBeUndefined();
    expect(keyNameOf("")).toBeUndefined();
    expect(keyNameOf("toString")).toBeUndefined();
  });
});

describe("sendsSystemKey", () => {
  it("marks the keys the PC blocks", () => {
    for (const key of ["sc_e05b", "SC_E05C", "sc_e05e", "sc_e05f", "sc_e063"]) expect(sendsSystemKey({ modifiers: [], key })).toBe(true);
    expect(sendsSystemKey({ modifiers: ["lctrl"], key: "escape" })).toBe(true);
    expect(sendsSystemKey({ modifiers: ["rctrl", "lshift"], key: "sc_01" })).toBe(true);
  });

  it("leaves the game's keys alone", () => {
    expect(sendsSystemKey({ modifiers: [], key: "escape" })).toBe(false);
    expect(sendsSystemKey({ modifiers: ["lalt"], key: "escape" })).toBe(false);
    expect(sendsSystemKey({ modifiers: ["lctrl"], key: "c" })).toBe(false);
    expect(sendsSystemKey({ modifiers: [], key: "sc_e05d" })).toBe(false);
  });
});

describe("raw keys", () => {
  it("are scan codes the PC can send", () => {
    expect(isRawKey("sc_56")).toBe(true);
    expect(isRawKey("sc_e05b")).toBe(true);
    expect(isRawKey("sc_00")).toBe(false);
    expect(isRawKey("sc_80")).toBe(false);
    expect(isRawKey("sc_e1")).toBe(false);
    expect(isRawKey("n")).toBe(false);
  });

  it("every table entry is one", () => {
    for (const scan of Object.values(RAW_SCAN_CODES)) expect(isRawKey(rawKeyName(scan))).toBe(true);
  });

  it("read as the physical key", () => {
    expect(keyLabel("sc_e05d")).toBe("ContextMenu");
    expect(keyLabel("sc_7f")).toBe("Key 7F");
    expect(keyLabel("sc_e07f")).toBe("Key E0 7F");
    expect(keyLabel("space")).toBe("space");
  });
});

/** Events as [type, code] or [type, code, time]. */
function play(events: Array<["down" | "up", string] | ["down" | "up", string, number]>): RecordStep {
  let step: RecordStep = { recording: { held: [] } };
  for (const [type, code, time] of events) {
    if ("combo" in step) return step;
    step = recordKey(step.recording, type, code, time);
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

  it("ignores stray key-ups", () => {
    expect(play([["up", "KeyA"], ["up", "AltLeft"]])).toEqual({ recording: { held: [] } });
  });

  it("says when a key can't be sent, and keeps listening", () => {
    expect(play([["down", "ShiftLeft"], ["down", "Unidentified"]])).toEqual({ recording: { held: ["lshift"] }, unsupported: "Unidentified" });
    expect(play([["down", "Pause"], ["down", "KeyA"]])).toEqual({ combo: { modifiers: [], key: "a" } });
  });

  it("records keys without a Star Citizen name by scan code", () => {
    expect(play([["down", "AltLeft"], ["down", "ContextMenu"]])).toEqual({ combo: { modifiers: ["lalt"], key: "sc_e05d" } });
  });

  it("sees AltGr as RAlt alone, without the Ctrl Windows adds", () => {
    expect(play([["down", "ControlLeft", 1000], ["down", "AltRight", 1000], ["down", "IntlBackslash", 1200]])).toEqual({ combo: { modifiers: ["ralt"], key: "oem_102" } });
    expect(play([["down", "ControlLeft", 1000], ["down", "AltRight", 1001], ["up", "ControlLeft", 1300], ["up", "AltRight", 1300]])).toEqual({ combo: { modifiers: [], key: "ralt" } });
  });

  it("keeps a real LCtrl held before RAlt", () => {
    expect(play([["down", "ControlLeft", 1000], ["down", "AltRight", 1400], ["down", "KeyU", 1600]])).toEqual({ combo: { modifiers: ["lctrl", "ralt"], key: "u" } });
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
    expect(formatCombo({ modifiers: ["ralt"], key: "sc_e05d" })).toBe("RAlt + ContextMenu");
  });
});
