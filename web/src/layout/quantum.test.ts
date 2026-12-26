import { describe, expect, it } from "vitest";
import { jumpOf, masterModeOf, quantumOf } from "./quantum";

describe("jumpOf", () => {
  it("keeps the start while the distance runs down, also for a widget that comes back", () => {
    const jump = jumpOf(undefined, 1000, "Hurston");
    expect(jump).toEqual({ start: 1000, destination: "Hurston" });
    expect(jumpOf(jump, 300, "Hurston")).toBe(jump);
    // A frame without the destination is still the same jump.
    expect(jumpOf(jump, 300, undefined)).toBe(jump);
    expect(jumpOf({ start: 1000 }, 300, "Hurston")).toEqual({ start: 1000, destination: "Hurston" });
  });

  it("starts over for another destination, or more distance than it began with", () => {
    const jump = { start: 1000, destination: "Hurston" };
    expect(jumpOf(jump, 500, "ArcCorp")).toEqual({ start: 500, destination: "ArcCorp" });
    expect(jumpOf(jump, 2000, "Hurston")).toEqual({ start: 2000, destination: "Hurston" });
  });
});

describe("quantumOf", () => {
  it("is undefined without a quantum travel message", () => {
    expect(quantumOf(undefined)).toBeUndefined();
    expect(quantumOf("QUANTUM_TRAVEL_STATE_IDLE")).toBeUndefined();
  });

  it("reads each phase from the state's enum name, or its number", () => {
    expect(quantumOf({ state: "QUANTUM_TRAVEL_STATE_OFF" })?.phase).toBe("off");
    expect(quantumOf({ state: "QUANTUM_TRAVEL_STATE_IDLE" })?.phase).toBe("idle");
    expect(quantumOf({ state: "QUANTUM_TRAVEL_STATE_ALIGNING", spool_ratio: 1, calibration_ratio: 0.4 })?.phase).toBe("calibrating");
    expect(quantumOf({ state: "QUANTUM_TRAVEL_STATE_TRAVELING" })?.phase).toBe("traveling");
    expect(quantumOf({ state: "QUANTUM_TRAVEL_STATE_COOLDOWN" })?.phase).toBe("cooldown");
    expect(quantumOf({ state: "QUANTUM_TRAVEL_STATE_UNSPECIFIED" })?.phase).toBe("off");
    expect(quantumOf({ state: 4 })?.phase).toBe("traveling");
    expect(quantumOf({ state: 3 })?.phase).toBe("spooling");
  });

  it("tells spooling, online and calibrating apart by the ratios", () => {
    const idle = (spool_ratio: number, calibration_ratio = 0) => quantumOf({ state: "QUANTUM_TRAVEL_STATE_IDLE", spool_ratio, calibration_ratio })?.phase;
    const aligning = (spool_ratio: number, calibration_ratio = 0) => quantumOf({ state: "QUANTUM_TRAVEL_STATE_ALIGNING", spool_ratio, calibration_ratio })?.phase;
    expect(idle(0)).toBe("idle");
    expect(idle(0.5)).toBe("spooling");
    expect(idle(1)).toBe("online");
    expect(idle(1, 0.3)).toBe("calibrating");
    expect(aligning(0)).toBe("spooling");
    expect(aligning(0.5, 1)).toBe("spooling");
    expect(aligning(1, 0)).toBe("calibrating");
  });

  it("is off while idle or aligning in SCM or stealth mode", () => {
    const idle = { state: "QUANTUM_TRAVEL_STATE_IDLE", spool_ratio: 1 };
    expect(quantumOf(idle, { mode: "VEHICLE_MASTER_MODE_SCM" })?.phase).toBe("off");
    expect(quantumOf(idle, { mode: "VEHICLE_MASTER_MODE_STEALTH" })?.phase).toBe("off");
    expect(quantumOf(idle, { mode: 2 })?.phase).toBe("off");
    expect(quantumOf(idle, { mode: "VEHICLE_MASTER_MODE_NAVIGATION" })?.phase).toBe("online");
    expect(quantumOf(idle, { mode: "VEHICLE_MASTER_MODE_UNSPECIFIED" })?.phase).toBe("online");
    expect(quantumOf(idle)?.phase).toBe("online");
    expect(quantumOf({ state: "QUANTUM_TRAVEL_STATE_COOLDOWN" }, { mode: "VEHICLE_MASTER_MODE_SCM" })?.phase).toBe("cooldown");
  });

  it("finds the master mode next to the quantum message", () => {
    expect(masterModeOf({ section: "vehicle", path: "state.quantum_travel" })).toEqual({ section: "vehicle", path: "state.master_mode" });
    expect(masterModeOf({ section: "x", path: "qt" })).toEqual({ section: "x", path: "master_mode" });
  });

  it("is ready once spooled and calibrated", () => {
    expect(quantumOf({ state: "QUANTUM_TRAVEL_STATE_ALIGNING", spool_ratio: 1, calibration_ratio: 0.9995 })?.phase).toBe("ready");
    expect(quantumOf({ state: "QUANTUM_TRAVEL_STATE_IDLE", spool_ratio: 1, calibration_ratio: 1 })?.phase).toBe("ready");
  });

  it("keeps the ratios in 0–1 and reads the travel's ETA, distance and destination", () => {
    const q = quantumOf({
      state: "QUANTUM_TRAVEL_STATE_TRAVELING",
      spool_ratio: 1.2,
      calibration_ratio: -0.1,
      eta_seconds: 95.5,
      remaining_distance_m: "1200000000",
      destination: { id: "x", display_name: "ARC-L1" },
    });
    expect(q).toEqual({ phase: "traveling", spool: 1, calibration: 0, eta: 95.5, distance: 1.2e9, destination: "ARC-L1" });
    expect(quantumOf({ state: "QUANTUM_TRAVEL_STATE_IDLE", destination: { display_name: "" } })?.destination).toBeUndefined();
  });
});
