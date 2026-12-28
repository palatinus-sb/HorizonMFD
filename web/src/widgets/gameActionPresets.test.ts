import { describe, expect, it } from "vitest";
import api from "../../../proto/sc/game/telemetry/v1/api.proto?raw";
import types from "../../../proto/sc/game/telemetry/v1/types.proto?raw";
import actions from "../../../server/src/HorizonMFD.Core/Input/game-actions.json";
import { ctxWith } from "../layout/testing";
import type { Condition, InputAction, Toggle, TouchButton, ValueRef, Widget, WidgetKind } from "../layout/types";
import { GAME_ACTION_PRESETS } from "./gameActionPresets";
import { isOn, KINDS, kindVariants, resolveWidget, widgetActions } from "./registry";

/** The proto's messages (field name → type) and enums (their values), nested ones by their last name. */
function parseProto(text: string) {
  const messages = new Map<string, Map<string, string>>();
  const enums = new Map<string, Set<string>>();
  const open: { kind: string; name: string }[] = [];
  for (const line of text.split("\n")) {
    const start = /^\s*(message|enum|oneof|service)\s+(\w+)\s*\{/.exec(line);
    if (start) {
      open.push({ kind: start[1], name: start[2] });
      if (start[1] === "message") messages.set(start[2], new Map());
      if (start[1] === "enum") enums.set(start[2], new Set());
      if (line.includes("}")) open.pop();
      continue;
    }
    if (/^\s*\}/.test(line)) open.pop();
    const inside = open.at(-1);
    const field = /^\s*(?:optional\s+|repeated\s+)?([\w.]+)\s+(\w+)\s*=\s*\d+/.exec(line);
    if (inside?.kind === "message" && field) messages.get(inside.name)!.set(field[2], field[1].split(".").at(-1)!);
    const value = /^\s*(\w+)\s*=\s*\d+/.exec(line);
    if (inside?.kind === "enum" && value) enums.get(inside.name)!.add(value[1]);
  }
  return { messages, enums };
}

const { messages, enums } = parseProto(`${api}\n${types}`);

function typeOf({ section, path }: ValueRef): string | undefined {
  let type = messages.get("TelemetryStreamResponse")?.get(section);
  for (const part of path.split(".")) type = type && messages.get(type)?.get(part);
  return type;
}

function leaves(c: Condition): Extract<Condition, { ref: ValueRef }>[] {
  if ("all" in c) return c.all.flatMap(leaves);
  if ("any" in c) return c.any.flatMap(leaves);
  if ("not" in c) return leaves(c.not);
  return [c];
}

describe.each(GAME_ACTION_PRESETS.map((p) => [p.id, p] as const))("%s", (_, preset) => {
  it("triggers an action the game has", () => {
    expect(actions.map((a) => a.name)).toContain(preset.action);
  });

  it("reads fields and values the game sends", () => {
    for (const leaf of [preset.on, preset.processing].flatMap((c) => (c ? leaves(c) : []))) {
      const type = typeOf(leaf.ref);
      if (leaf.op === "==") expect(enums.get(type!), leaf.ref.path).toContain((leaf as { value: string }).value);
      else expect(type, leaf.ref.path).toBe("bool");
    }
  });
});

const BUTTON_KINDS: WidgetKind[] = ["touch-button", "toggle", "lit-key", "ap-key", "rocker"];

it.each(BUTTON_KINDS)("a %s starts blank, or as a preset with its action", (kind) => {
  const [blank, ...ready] = kindVariants(kind);
  expect(blank).toMatchObject({ id: "blank", create: expect.any(Function) as unknown });
  expect(blank.create()).toEqual(KINDS[kind].create());
  expect(ready.map((v) => v.id)).toEqual(GAME_ACTION_PRESETS.filter((p) => kind !== "toggle" || p.on).map((p) => p.id));
  for (const v of ready) {
    const action = GAME_ACTION_PRESETS.find((p) => p.id === v.id)!.action;
    expect(widgetActions({ kind, ...v.create() } as Widget)).toMatchObject([{ kind: "scAction", action }]);
  }
});

it("lists each preset once, with its group's together", () => {
  expect(new Set(GAME_ACTION_PRESETS.map((p) => p.id)).size).toBe(GAME_ACTION_PRESETS.length);
  const groups = GAME_ACTION_PRESETS.map((p) => p.group).filter((g, i, all) => g !== all[i - 1]);
  expect(new Set(groups).size).toBe(groups.length);
});

it("asks to confirm only what can't be undone", () => {
  const confirmed = kindVariants("touch-button").filter((v) => (v.create() as TouchButton).action?.kind === "scAction" && "confirm" in (v.create() as TouchButton).action!);
  expect(confirmed.map((v) => v.id)).toEqual(["eject", "self-destruct", "jettison-cargo"]);
});

const made = (kind: WidgetKind, id: string) => ({ id, kind, position: { x: 0, y: 0, w: 1, h: 1 }, ...kindVariants(kind).find((v) => v.id === id)!.create() }) as Widget;

it.each(BUTTON_KINDS)("a %s with another action for on goes by the state it shows", (kind) => {
  const lights = made(kind, "lights");
  const lit = (on: boolean) => ctxWith({ vehicle: { state: { lights_enabled: on } } });
  // One the game doesn't report counts as off.
  expect([lit(false), lit(true), ctxWith({})].map((ctx) => isOn(lights, 0, ctx))).toEqual([false, true, false]);
});

it("takes the toggle where the game has one", () => {
  const names = new Set(actions.map((a) => a.name));
  const oneWay = GAME_ACTION_PRESETS.filter((p) => /_(on|off)$/.test(p.action) && names.has(p.action.replace(/_(on|off)$/, "_toggle")));
  expect(oneWay).toEqual([]);
  expect(GAME_ACTION_PRESETS.flatMap((p) => ("offAction" in p ? [p.id] : []))).toEqual([]);
});

it("goes by an action's own condition over the lit state, which a split button doesn't have", () => {
  const position = { x: 0, y: 0, w: 1, h: 1 };
  const when = (path: string): Condition => ({ ref: { section: "vehicle", path }, op: "truthy" });
  const action: InputAction = { kind: "scAction", action: "v_vtol_on", offAction: "v_vtol_off" };
  const key = { id: "k", kind: "lit-key", position, label: "K", active: { when: when("lit") }, action } as Widget;
  const split = { id: "s", kind: "split-button", position, top: { text: "A", litWhen: when("lit") }, bottom: { text: "B" }, action } as Widget;
  const own = (w: Widget) => ({ ...w, action: { ...action, onWhen: when("own") } }) as Widget;
  const ctx = ctxWith({ vehicle: { lit: true, own: false } });
  const other = ctxWith({ vehicle: { lit: false, own: true } });
  expect([key, own(key), split, own(split)].map((w) => [isOn(w, 0, ctx), isOn(w, 0, other)])).toEqual([[true, false], [false, true], [false, false], [false, true]]);
});

it("shows the state the game reports", () => {
  const gear = (state: string) => ctxWith({ vehicle: { state: { flight: { state: { gear: `VEHICLE_COMPONENT_DEPLOYMENT_STATE_${state}` } } } } });
  const states = (kind: WidgetKind) => ["RETRACTED", "DEPLOYING", "DEPLOYED"].map((s) => resolveWidget(made(kind, "gear"), gear(s)).state);
  for (const kind of BUTTON_KINDS) expect(states(kind), kind).toEqual(["idle", "processing", "active"]);

  const coupled = (enabled: boolean) => ctxWith({ vehicle: { state: { flight: { settings: { ifcs_coupled: { enabled } } } } } });
  const decoupled = made("toggle", "decoupled") as Toggle;
  expect([coupled(true), coupled(false), ctxWith({})].map((c) => resolveWidget(decoupled, c).state)).toEqual(["idle", "active", "idle"]);
});
