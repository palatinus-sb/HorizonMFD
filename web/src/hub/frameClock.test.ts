import { describe, expect, it } from "vitest";
import type { Status } from "../types";
import { frameAge, noteStatus, startFrameClock } from "./frameClock";

const status = (framesReceived: number, lastFrameAt = "2020-01-01T00:00:00.000Z"): Status => ({
  connected: true,
  grpcAddress: "127.0.0.1:2942",
  lastFrameAt,
  framesReceived,
  connectedSince: null,
  lastError: null,
});

describe("frameClock", () => {
  it("measures on this device's clock, whatever the PC's timestamps say", () => {
    let clock = startFrameClock(1000);
    clock = noteStatus(clock, status(10), 1100);
    expect(frameAge(clock, 1500)).toBe(500);
    clock = noteStatus(clock, status(11), 1600);
    expect(frameAge(clock, 1700)).toBe(100);
  });

  it("ages while the count stands still", () => {
    let clock = noteStatus(startFrameClock(0), status(5), 0);
    clock = noteStatus(clock, status(6), 1000);
    clock = noteStatus(clock, status(6), 2000);
    clock = noteStatus(clock, status(6), 7000);
    expect(frameAge(clock, 7000)).toBe(6000);
  });

  it("counts a restarted app's lower count as new frames, and ignores a missing status", () => {
    let clock = noteStatus(startFrameClock(0), status(500), 0);
    clock = noteStatus(clock, status(3), 4000);
    expect(frameAge(clock, 4000)).toBe(0);
    expect(noteStatus(clock, null, 9000)).toBe(clock);
  });
});
