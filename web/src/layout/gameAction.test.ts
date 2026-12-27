import { describe, expect, it } from "vitest";
import actions from "../../../server/src/HorizonMFD.Core/Input/game-actions.json";
import { actionLabel, categoryLabel, categoryOrder, confirmMs, defaultConfirm } from "./gameAction";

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

it("asks to confirm the actions that can't be undone", () => {
  const risky = ["v_self_destruct", "v_eject", "v_jettison_volatile_cargo"];
  expect(actions.filter((a) => defaultConfirm(a.name)).map((a) => a.name).sort()).toEqual([...risky].sort());
  expect(confirmMs({ mode: "hold" })).toBe(1000);
  expect(confirmMs({ mode: "tap" })).toBe(3000);
  expect(confirmMs({ mode: "tap", ms: 500 })).toBe(500);
});
