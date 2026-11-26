import { describe, expect, it } from "vitest";
import { applySnapshot, applyStatus, applyUpdate, EMPTY_VIEW, MAX_EVENTS } from "./telemetryMerge";
import type { BufferedEvent, Status } from "./types";

const status = (frames: number): Status => ({
  connected: true,
  grpcAddress: "127.0.0.1:2942",
  lastFrameAt: null,
  framesReceived: frames,
  connectedSince: null,
  lastError: null,
});
const event = (seq: number): BufferedEvent => ({ seq, receivedAt: "2026-11-25T12:00:00.000Z", event: {} });
const section = (data: unknown) => ({ data, updatedAt: "2026-11-25T12:00:00.000Z" });

describe("telemetry merge", () => {
  it("replaces on snapshot, merges updates and skips events already seen", () => {
    const snap = applySnapshot({ status: status(1), sections: { actor: section(1), vehicle: section(2) }, events: [event(1), event(2)] });
    const next = applyUpdate(snap, { status: status(2), sections: { actor: section(3) }, events: [event(2), event(3)] });
    expect(next.sections).toEqual({ actor: section(3), vehicle: section(2) });
    expect(next.events.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(next.status?.framesReceived).toBe(2);
    expect(applyUpdate(next, { status: status(3), sections: {}, events: [] }).events).toBe(next.events);
  });

  it("fills in from updates alone when the snapshot was missed", () => {
    const next = applyUpdate(EMPTY_VIEW, { status: status(7), sections: { vehicle: section(1) }, events: [event(5)] });
    expect(next.sections).toEqual({ vehicle: section(1) });
    expect(next.events.map((e) => e.seq)).toEqual([5]);
    expect(next.status?.framesReceived).toBe(7);
  });

  it("keeps only the latest events", () => {
    const many = Array.from({ length: MAX_EVENTS + 10 }, (_, i) => event(i + 1));
    expect(applySnapshot({ status: status(1), sections: {}, events: many }).events).toHaveLength(MAX_EVENTS);
  });

  it("replaces the status alone", () => {
    expect(applyStatus(EMPTY_VIEW, status(5))).toEqual({ ...EMPTY_VIEW, status: status(5) });
  });
});
