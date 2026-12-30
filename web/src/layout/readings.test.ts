import { describe, expect, it } from "vitest";
import { ACTIVITY_PRESETS, DEFAULT_EVENT_TYPES, EVENT_TYPES, eventsOf, presetOfTypes } from "./activity";
import { contractOf, heldContracts, timeLeft } from "./contract";
import { headingOf, headingTicks, toHeading, unwrapHeading } from "./heading";
import { describeInjuries, injuriesOf } from "./injuries";
import { loadoutOf } from "./loadout";
import { locationOf, shownPlaces } from "./location";
import { ctxWith, NOW } from "./testing";
import { groupWeapons, weaponName, weaponsOf } from "./weapons";

// What the heading, location, contract, weapons, loadout, injuries and activity widgets make of the game's messages.

describe("the heading", () => {
  it("turns the short way, also through north", () => {
    expect(unwrapHeading(359, 1)).toBe(361);
    expect(unwrapHeading(361, 359)).toBe(359);
    expect(unwrapHeading(1, 359)).toBe(-1);
    expect(unwrapHeading(90, 100)).toBe(100);
    expect(unwrapHeading(725, 0)).toBe(720);
  });

  it("settles: the same heading again is no turn", () => {
    let angle = 0;
    for (const heading of [277.2172, 0.1, 359.9, 33.333333]) {
      angle = unwrapHeading(angle, heading);
      expect(unwrapHeading(angle, heading)).toBe(angle);
      expect(toHeading(angle)).toBeCloseTo(heading, 6);
    }
  });

  it("has a tick every 10° and the compass points, past both ends of the strip", () => {
    const ticks = headingTicks(0, 90);
    expect(ticks[0].angle).toBeLessThan(-45);
    expect(ticks.at(-1)!.angle).toBeGreaterThan(45);
    expect(ticks.filter((t) => t.label).map((t) => [t.angle, t.label, t.point])).toEqual([
      [-60, "300", false],
      [-45, "NW", true],
      [-30, "330", false],
      [0, "N", true],
      [30, "30", false],
      [45, "NE", true],
      [60, "60", false],
    ]);
    expect(ticks.some((t) => t.angle === 5)).toBe(false);
  });

  it("leaves the numbers out when a wide strip has no room for them", () => {
    expect(headingTicks(720, 180).flatMap((t) => t.label ?? [])).toEqual(["W", "NW", "N", "NE", "E"]);
  });

  it("never reads 360", () => {
    const at = (heading: unknown, decimals?: number) => headingOf({ section: "v", path: "h", format: { decimals } }, ctxWith({ v: { h: heading } }));
    expect(at(277.2172, 0)).toEqual({ heading: 277.2172, text: "277" });
    expect(at(359.7, 0)).toEqual({ heading: 359.7, text: "0" });
    expect(at(359.7, 1).text).toBe("359.7");
    expect(at(360, 0)).toEqual({ heading: 0, text: "0" });
    expect(at(undefined, 0)).toEqual({ text: "—" });
  });
});

describe("the location", () => {
  it("lists the places from the system in, by display name or else id", () => {
    const raw = { hierarchy: [{ id: "StantonStar", display_name: "Stanton" }, { id: "", display_name: " " }, { id: "Ellis3", display_name: "" }], jurisdiction: { id: "Green", display_name: "Green" }, armistice_zone: true };
    expect(locationOf(raw)).toEqual({ places: ["Stanton", "Ellis3"], jurisdiction: "Green", armistice: true });
  });

  it("shows the places asked for, whatever their number", () => {
    const all = { system: true, between: true, place: true };
    const four = ["Stanton", "Crusader", "Orison", "Spaceport"];
    expect(shownPlaces(four, all)).toEqual(four);
    expect(shownPlaces(four, { ...all, system: false })).toEqual(["Crusader", "Orison", "Spaceport"]);
    expect(shownPlaces(four, { ...all, between: false })).toEqual(["Stanton", "Spaceport"]);
    expect(shownPlaces(four, { ...all, place: false })).toEqual(["Stanton", "Crusader", "Orison"]);
    expect(shownPlaces(four, { system: false, between: false, place: false })).toEqual([]);
    expect(shownPlaces(["Stanton", "Hurston"], { ...all, between: false })).toEqual(["Stanton", "Hurston"]);
    expect(shownPlaces(["Stanton", "Hurston"], { system: false, between: true, place: false })).toEqual([]);
    expect(shownPlaces([], all)).toEqual([]);
  });

  it("shows a single place as the system or where the player is", () => {
    expect(shownPlaces(["Stanton"], { system: false, between: false, place: true })).toEqual(["Stanton"]);
    expect(shownPlaces(["Stanton"], { system: true, between: false, place: false })).toEqual(["Stanton"]);
    expect(shownPlaces(["Stanton"], { system: false, between: true, place: false })).toEqual([]);
  });

  it("is nothing without a place, law or zone", () => {
    expect(locationOf(undefined)).toBeUndefined();
    expect(locationOf({ hierarchy: [], armistice_zone: false })).toBeUndefined();
    expect(locationOf({ hierarchy: "x", jurisdiction: { display_name: "UEE" } })).toEqual({ places: [], jurisdiction: "UEE", armistice: false });
  });
});

describe("the tracked contract", () => {
  it("reads the details", () => {
    const raw = { contract_id: "c", title: "Deliver", giver_name: "Covalex", current_objective: { text: "Go" }, objectives_completed: 2, objectives_total: 4, ends_at_unix_ms: String(NOW + 90_000) };
    expect(contractOf(raw)).toEqual({ id: "c", title: "Deliver", giver: "Covalex", objective: "Go", done: 2, total: 4, endsAt: NOW + 90_000 });
  });

  it("takes partial details, and none without a title or objective", () => {
    expect(contractOf({ title: "Deliver", giver_name: "" })).toEqual({ title: "Deliver", giver: undefined, objective: undefined, done: 0, total: 0, endsAt: undefined });
    expect(contractOf({ title: "", current_objective: { text: "Go" }, objectives_completed: 9, objectives_total: 4 })).toMatchObject({ title: "", objective: "Go", done: 4 });
    expect(contractOf({ title: "" })).toBeUndefined();
    expect(contractOf(undefined)).toBeUndefined();
  });

  it("holds a date against this device's clock and a game time against the game's", () => {
    expect(timeLeft(NOW + 90_000, NOW, 526_801)).toBe(90);
    expect(timeLeft(586_801, NOW, 526_801)).toBe(60);
    expect(timeLeft(586_801, NOW, undefined)).toBeUndefined();
  });

  it("says nothing of a time that has passed, or is too far off to be true", () => {
    expect(timeLeft(NOW - 1, NOW, undefined)).toBeUndefined();
    // The game's own calendar, some 930 years ahead.
    expect(timeLeft(Date.parse("2956-01-01T00:00:00Z"), NOW, undefined)).toBeUndefined();
    expect(timeLeft(undefined, NOW, 0)).toBeUndefined();
  });
});

describe("the contracts held", () => {
  const log = (...contracts: object[]) => ({ contracts });
  const a = { id: "a", definition_id: "da", title: "Same", objectives: [{ text: "One", state: "OBJECTIVE_STATE_COMPLETED" }, { text: "Two", state: "OBJECTIVE_STATE_OPEN" }], objectives_completed: 1 };
  const b = { id: "b", definition_id: "db", title: "Same", objectives: [], objectives_completed: 0 };

  it("finds the tracked one by its id, else by its title, and puts it first", () => {
    const ids = (tracked: object) => heldContracts(log(a, b), contractOf(tracked)).map((c) => [c.id, c.tracked]);
    expect(ids({ contract_id: "db", title: "Filled in" })).toEqual([["b", true], ["a", false]]);
    expect(ids({ contract_id: "x", title: "Same" })).toEqual([["a", true], ["b", false]]);
    expect(ids({ contract_id: "x", title: "Other" })).toEqual([[undefined, true], ["a", false], ["b", false]]);
  });

  it("takes the game's progress for the tracked one, and the log's when it has none", () => {
    expect(heldContracts(log(a), contractOf({ contract_id: "da", title: "Same", objectives_completed: 3, objectives_total: 5 }))[0]).toMatchObject({ done: 3, total: 5 });
    expect(heldContracts(log(a), contractOf({ contract_id: "da", title: "Same" }))[0]).toMatchObject({ done: 1, total: 2, objectives: ["Two"] });
  });

  it("leaves out what it can't read", () => {
    expect(heldContracts(undefined, undefined)).toEqual([]);
    expect(heldContracts(log({ id: "x" }, { title: "No id" }, { id: "y", title: "Y", objectives: "?" }), undefined)).toEqual([{ id: "y", definitionId: undefined, title: "Y", objectives: [], done: 0, total: 0, tracked: false }]);
  });
});

describe("the weapons", () => {
  const gun = (name: string, ready_to_fire = false, is_powered = true) => ({ name, ready_to_fire, is_powered, contained_in_preset: true });

  it("get a readable name from their id", () => {
    expect(weaponName("KLWE_LaserRepeater_S5_200000020734")).toEqual({ type: "KLWE_LaserRepeater_S5", maker: "KLWE", name: "Laser Repeater S5" });
    expect(weaponName("BEHR_BallisticGatling_S3").name).toBe("Ballistic Gatling S3");
    expect(weaponName("GATS_EMPDevice_S1").name).toBe("EMP Device S1");
    expect(weaponName("tractor_beam_200000020734")).toEqual({ type: "tractor_beam", name: "tractor beam" });
    expect(weaponName("")).toEqual({ type: "", name: "" });
  });

  it("are ready, waiting or without power", () => {
    const list = weaponsOf([gun("A", true), gun("A"), gun("A", true, false), null]);
    expect(list.map((w) => w.readiness)).toEqual(["ready", "waiting", "off"]);
    expect(weaponsOf(undefined)).toEqual([]);
  });

  it("group by type, in the order they come", () => {
    const list = weaponsOf([gun("KLWE_LaserRepeater_S5_200000020734", true), gun("BEHR_BallisticGatling_S3_200000020735"), gun("KLWE_LaserRepeater_S5_200000020736")]);
    expect(groupWeapons(list)).toEqual([
      { type: "KLWE_LaserRepeater_S5", maker: "KLWE", name: "Laser Repeater S5", guns: ["ready", "waiting"], ready: 1 },
      { type: "BEHR_BallisticGatling_S3", maker: "BEHR", name: "Ballistic Gatling S3", guns: ["waiting"], ready: 0 },
    ]);
  });
});

describe("the injuries", () => {
  it("reads the part, how bad it is and the tier, and leaves out what it can't read", () => {
    const raw = { injuries: [{ body_part: "BODY_PART_LEFT_LEG", severity: "INJURY_SEVERITY_SEVERE", tier: 1 }, { body_part: "BODY_PART_HEAD", severity: "INJURY_SEVERITY_MINOR", tier: 0 }, { body_part: "BODY_PART_TAIL", severity: "INJURY_SEVERITY_MINOR" }, null] };
    expect(injuriesOf(raw)).toEqual([{ part: "leftLeg", severity: "severe", tier: 1 }, { part: "head", severity: "minor", tier: undefined }]);
    expect(describeInjuries(injuriesOf(raw))).toBe("Injuries: left leg severe tier 1, head minor");
    expect(injuriesOf(undefined)).toEqual([]);
    expect(injuriesOf({ injuries: "x" })).toEqual([]);
  });
});

describe("the activity", () => {
  it("has presets, recognized by their types in any order", () => {
    for (const preset of ACTIVITY_PRESETS) expect(presetOfTypes([...preset.types].reverse())).toBe(preset);
    expect(new Set(ACTIVITY_PRESETS.flatMap((p) => p.types)).size).toBe(EVENT_TYPES.length);
    expect(presetOfTypes(["zone"])).toBeUndefined();
    expect(presetOfTypes([])).toBeUndefined();
  });

  it("reads the events of the types asked for, and leaves out what it can't read", () => {
    const event = (type: string, text: string, extra: object = {}) => ({ at_unix_ms: String(NOW), type: `LOG_EVENT_TYPE_${type}`, text, tone: "LOG_EVENT_TONE_UNSPECIFIED", ...extra });
    const raw = { events: [event("CONTRACT", "Failed", { tone: "LOG_EVENT_TONE_BAD" }), event("ZONE", "Entered"), event("NEW", "?"), event("HANGAR", ""), event("HANGAR", "x", { at_unix_ms: null }), null] };
    expect(eventsOf(raw, DEFAULT_EVENT_TYPES)).toEqual([{ at: NOW, type: "contract", text: "Failed", tone: "bad" }]);
    expect(eventsOf(raw, ["zone"])).toEqual([{ at: NOW, type: "zone", text: "Entered", tone: undefined }]);
    expect(eventsOf(undefined, DEFAULT_EVENT_TYPES)).toEqual([]);
  });
});

describe("the loadout", () => {
  const item = (name: string, extra: object = {}) => ({ class: name.toLowerCase(), name, ...extra });

  it("reads the pieces worn, the weapons and tools with their parts, and the supplies", () => {
    const raw = {
      helmet: item("Helmet", { weight: "ARMOR_WEIGHT_HEAVY", stowed: true }),
      torso: null,
      undersuit: item("Suit", { weight: "ARMOR_WEIGHT_UNSPECIFIED", stowed: false }),
      in_hand: item("Rifle"),
      weapons: [item("Rifle", { in_hand: true, parts: [item("Magazine"), item("Scope")] })],
      utilities: [item("Tool", { in_hand: false, parts: [] })],
      supplies: [item("MedPen", { count: 2 })],
    };
    expect(loadoutOf(raw)).toEqual({
      armor: { helmet: { name: "Helmet", weight: "heavy", stowed: true }, undersuit: { name: "Suit", weight: undefined, stowed: false } },
      items: [
        { name: "Rifle", inHand: true, parts: ["Magazine", "Scope"] },
        { name: "Tool", inHand: false, parts: [] },
      ],
      supplies: [{ name: "MedPen", count: 2 }],
    });
  });

  it("is nothing without gear, and leaves out what it can't read", () => {
    expect(loadoutOf(undefined)).toBeUndefined();
    expect(loadoutOf({ helmet: null, weapons: [], utilities: [], supplies: [] })).toBeUndefined();
    expect(loadoutOf({ helmet: "x", weapons: "x", supplies: [null, {}, item("Pen")] })).toEqual({ armor: {}, items: [], supplies: [{ name: "Pen", count: 1 }] });
  });
});
