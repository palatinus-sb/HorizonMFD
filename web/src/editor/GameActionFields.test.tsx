// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import actions from "../../../server/src/HorizonMFD.Core/Input/game-actions.json";
import { ActionSelect, actionGroups, findActions, withAction, withOffAction } from "./GameActionFields";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("groups the game's actions, flight first and emotes last", () => {
  const groups = actionGroups(actions);
  expect(groups[0].label).toBe("Flight");
  expect(groups.at(-1)?.label).toBe("Emotes");
  expect(groups.flatMap((g) => g.options)).toHaveLength(actions.length);
});

it("finds actions by label first, and by the game's name or the category after those", () => {
  const groups = actionGroups(actions);
  const light = findActions(groups, "light");
  // Flight matches too, inside a word: after the lights, and without the rest of its category.
  expect(light.byLabel[0].label).toMatch(/^Light/);
  expect(light.byLabel.map((o) => o.label)).toContain("Toggle flashlight");
  expect([...light.byLabel, ...light.others].every((o) => o.label.toLowerCase().includes("light"))).toBe(true);
  expect(light.byLabel.find((o) => o.value === "v_lights")?.note).toBe("Lights");

  const named = findActions(groups, "v_toggle_landing");
  expect(named.byLabel).toEqual([]);
  expect(named.others.map((o) => o.note)).toEqual(["Flight · v_toggle_landing_system"]);
});

/** What's listed in the open picker, headings too. */
const listed = () => [...document.querySelectorAll(".ant-select-item")].map((item) => item.textContent);

it("lists other matches under a separator while searching, and the categories again after", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ source: "bundled", actions: [
    { name: "v_lights", category: "lights_controller", holdable: false },
    { name: "v_flightready", category: "spaceship_movement", holdable: false },
    { name: "v_eject", category: "spaceship_movement", holdable: false },
    { name: "flight_recorder", category: "player", holdable: false },
  ] })));
  const all = ["Flight", "Eject", "Flightready", "Lights", "Lights", "Player", "Flight recorder"];
  const onChange = vi.fn();
  render(<ActionSelect id="does" value="v_eject" onChange={onChange} />);
  const box = screen.getByRole("combobox");
  await userEvent.click(box);
  await waitFor(() => expect(listed()).toEqual(all));
  await userEvent.type(box, "flight");
  expect(listed()).toEqual(["FlightreadyFlight", "Flight recorderPlayer", "Other matches", "EjectFlight · v_eject"]);
  // The best match is the highlighted one, though another's game name starts with the search.
  expect(document.querySelector(".ant-select-item-option-active")?.textContent).toBe("FlightreadyFlight");
  await userEvent.click(screen.getByText("Flightready"));
  expect(onChange).toHaveBeenCalledWith("v_flightready", false);
  await userEvent.click(box);
  await waitFor(() => expect(listed()).toEqual(all));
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
