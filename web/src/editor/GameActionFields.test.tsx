// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import actions from "../../../server/src/HorizonMFD.Core/Input/game-actions.json";
import { actionGroups, matchesSearch, withAction, withOffAction } from "./GameActionFields";

it("groups the game's actions, flight first and emotes last", () => {
  const groups = actionGroups(actions);
  expect(groups[0].label).toBe("Flight");
  expect(groups.at(-1)?.label).toBe("Emotes");
  expect(groups.flatMap((g) => g.options)).toHaveLength(actions.length);
});

it("finds an action by words of its label or its name", () => {
  const gear = { value: "v_toggle_landing_system", label: "Toggle landing system" };
  expect(matchesSearch("landing togg", gear)).toBe(true);
  expect(matchesSearch("v_toggle", gear)).toBe(true);
  expect(matchesSearch("vtol", gear)).toBe(false);
});

it("sets and clears the action for while it's on", () => {
  const onWhen = { ref: { section: "vehicle", path: "state.lights_enabled" }, op: "truthy" as const };
  const pair = { kind: "scAction" as const, action: "v_lights_on", offAction: "v_lights_off", onWhen };
  expect(withOffAction({ kind: "scAction", action: "v_lights_on", holdMs: 300 }, "v_lights_off", false)).toEqual({ kind: "scAction", action: "v_lights_on", offAction: "v_lights_off" });
  expect(withOffAction(pair, "v_lights", false)).toEqual({ ...pair, offAction: "v_lights" });
  expect(withOffAction(pair, undefined, true)).toEqual({ kind: "scAction", action: "v_lights_on" });
  expect(withAction(pair, "v_vtol_on", false)).toEqual({ ...pair, action: "v_vtol_on" });
});

describe("withAction", () => {
  it("asks to confirm an action that can't be undone, as chosen before if it was", () => {
    expect(withAction({ kind: "scAction", action: "" }, "v_eject", false)).toEqual({ kind: "scAction", action: "v_eject", confirm: { mode: "hold" } });
    const tap = { mode: "tap" as const, ms: 2000 };
    expect(withAction({ kind: "scAction", action: "v_lights", confirm: tap }, "v_eject", false).confirm).toEqual(tap);
  });

  it("drops what came with the previous action, and keeps the user's own confirming", () => {
    expect(withAction({ kind: "scAction", action: "v_eject", confirm: { mode: "hold" } }, "v_lights", false)).toEqual({ kind: "scAction", action: "v_lights" });
    expect(withAction({ kind: "scAction", action: "v_invoke_ping", holdMs: 300 }, "v_lights", false)).toEqual({ kind: "scAction", action: "v_lights" });
    expect(withAction({ kind: "scAction", action: "v_invoke_ping", holdMs: 300 }, "v_scanning_trigger_scan", true).holdMs).toBe(300);
    expect(withAction({ kind: "scAction", action: "v_vtol_on", confirm: { mode: "tap" } }, "v_lights", false).confirm).toEqual({ mode: "tap" });
  });
});
