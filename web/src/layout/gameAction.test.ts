import { describe, expect, it } from "vitest";
import actions from "../../../server/src/HorizonMFD.Core/Input/game-actions.json";
import { actionLabel, categoryLabel, categoryOrder, confirmMs, defaultConfirm, gameActionsOf, pressesKeys } from "./gameAction";
import type { InputAction } from "./types";

describe("actionLabel", () => {
  it.each([
    ["v_ifcs_gsafe_on", "IFCS G-safe on"],
    ["v_toggle_landing_system", "Toggle landing system"],
    ["toggleEquipHelmet", "Toggle equip helmet"],
    ["emote_wave", "Emote wave"],
    ["mobiglas", "Mobiglas"],
    ["", ""],
  ])("writes %s in words", (name, label) => {
    expect(actionLabel(name)).toBe(label);
  });

  it("tells every action of the game apart", () => {
    expect(new Set(actions.map((a) => actionLabel(a.name))).size).toBe(actions.length);
  });
});

it("has a name for each of the game's categories, and copes with new ones", () => {
  for (const { category } of actions) expect(categoryOrder(category), category).toBeLessThan(100);
  expect(categoryLabel("spaceship_new_thing")).toBe("Spaceship new thing");
  expect(categoryOrder("spaceship_new_thing")).toBeGreaterThan(100);
});

it("tells which actions trigger the game's, and which press keys", () => {
  const key = { keys: { modifiers: [], key: "n" }, delayMs: 0 };
  const nav = { action: "v_master_mode_set_nav", delayMs: 0 };
  const sequence = (...steps: Extract<InputAction, { kind: "sequence" }>["steps"]): InputAction => ({ kind: "sequence", steps });
  const looks = (a: InputAction) => [gameActionsOf(a), pressesKeys(a)];
  expect(looks({ kind: "scAction", action: "v_lights" })).toEqual([["v_lights"], false]);
  expect(looks({ kind: "scAction", action: "v_lights_on", offAction: "v_lights_off" })).toEqual([["v_lights_on", "v_lights_off"], false]);
  expect(looks({ kind: "tap", keys: key.keys })).toEqual([[], true]);
  expect(looks(sequence(key))).toEqual([[], true]);
  expect(looks(sequence(nav))).toEqual([["v_master_mode_set_nav"], false]);
  expect(looks(sequence(nav, key))).toEqual([["v_master_mode_set_nav"], true]);
  expect(gameActionsOf(undefined)).toEqual([]);
});

it("asks to confirm the actions that can't be undone", () => {
  const risky = ["v_self_destruct", "v_eject", "v_jettison_volatile_cargo"];
  expect(actions.filter((a) => defaultConfirm(a.name)).map((a) => a.name).sort()).toEqual([...risky].sort());
  expect(confirmMs({ mode: "hold" })).toBe(1000);
  expect(confirmMs({ mode: "tap" })).toBe(3000);
  expect(confirmMs({ mode: "tap", ms: 500 })).toBe(500);
});
