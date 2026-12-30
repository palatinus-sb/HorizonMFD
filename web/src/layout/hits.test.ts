import { describe, expect, it } from "vitest";
import { hitsBetween, shipReading, type ShipReading } from "./hits";
import { ctxWith } from "./testing";

const reading = (extra: Partial<ShipReading> = {}): ShipReading => ({ ship: "Arrow ABCD_Arrow", mode: "VEHICLE_MASTER_MODE_SCM", powered: true, hull: 1, faces: [1, 1, 1, 1], ...extra });

describe("a hit", () => {
  it("is a face or the hull that went down", () => {
    expect(hitsBetween(reading(), reading())).toEqual([]);
    expect(hitsBetween(reading(), reading({ faces: [1, 0.9, 1, 0.2] }))).toEqual([1, 3]);
    expect(hitsBetween(reading(), reading({ hull: 0.999, faces: [0, 1, 1, 1] }))).toEqual(["hull", 0]);
    expect(hitsBetween(reading({ hull: 0.5, faces: [0.1, 0, 0, 0] }), reading())).toEqual([]);
  });

  it("isn't noise in a face", () => {
    expect(hitsBetween(reading(), reading({ faces: [0.999, 1, 1, 1] }))).toEqual([]);
  });

  it("isn't shields that are switched off or go down for another mode, but the hull still counts", () => {
    const down = { hull: 0.9, faces: [0, 0, 0, 0] };
    const nav = "VEHICLE_MASTER_MODE_NAVIGATION";
    expect(hitsBetween(reading(), reading({ ...down, powered: false }))).toEqual(["hull"]);
    expect(hitsBetween(reading(), reading({ ...down, mode: nav }))).toEqual(["hull"]);
    expect(hitsBetween(reading({ mode: nav }), reading({ ...down, mode: nav }))).toEqual(["hull"]);
    expect(hitsBetween(reading({ mode: nav }), reading(down))).toEqual(["hull"]);
  });

  it("isn't told between two ships, other faces, or without values", () => {
    const low = { hull: 0.1, faces: [0.1, 0.1, 0.1, 0.1] };
    expect(hitsBetween(reading(), reading({ ...low, ship: "Hawk" }))).toEqual([]);
    expect(hitsBetween(reading(), reading({ hull: 0.1, faces: [0.1] }))).toEqual([]);
    expect(hitsBetween(reading({ hull: undefined, faces: [undefined] }), reading({ hull: 0.5, faces: [0.5] }))).toEqual([]);
    expect(hitsBetween(reading({ faces: [1] }), reading({ hull: undefined, faces: [undefined] }))).toEqual([]);
  });
});

describe("the ship's reading", () => {
  const of = (state: object) => shipReading(ctxWith({ vehicle: { state } }), 1, [1]);

  it("has the ship, its mode and whether the shields have power", () => {
    const state = { name: "Arrow", class_name: "ABCD_Arrow", master_mode: { mode: "VEHICLE_MASTER_MODE_SCM" } };
    expect(of({ ...state, power: { shield_generators: true, shield_emitters: true } })).toEqual(reading({ faces: [1] }));
    expect(of({ power: { shield_generators: false, shield_emitters: true } }).powered).toBe(false);
    expect(of({ power: { shield_generators: true, shield_emitters: false } }).powered).toBe(false);
  });

  it("takes what the game doesn't send for shields that are up", () => {
    expect(of({})).toMatchObject({ powered: true, mode: undefined });
    expect(shipReading(ctxWith({}), undefined, []).powered).toBe(true);
  });
});
