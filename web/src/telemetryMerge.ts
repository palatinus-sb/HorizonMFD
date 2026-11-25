import type { BufferedEvent, SectionState, SnapshotMessage, Status, UpdateMessage } from "./types";

/** Recent events kept in the view. */
export const MAX_EVENTS = 200;

export interface TelemetryView {
  status: Status | null;
  sections: Record<string, SectionState>;
  events: BufferedEvent[];
}

export const EMPTY_VIEW: TelemetryView = { status: null, sections: {}, events: [] };

/**
 * The client side of the telemetry stream, shared by the SSE stream and the viewer hub (both send
 * the same messages): `snapshot` replaces everything, `update` merges changed sections and appends
 * new events, `status` replaces the status.
 */
export function applySnapshot(msg: SnapshotMessage): TelemetryView {
  return { status: msg.status, sections: msg.sections, events: msg.events.slice(-MAX_EVENTS) };
}

export function applyUpdate(prev: TelemetryView, msg: UpdateMessage): TelemetryView {
  const lastSeq = prev.events.at(-1)?.seq ?? 0;
  const fresh = msg.events.filter((ev) => ev.seq > lastSeq);
  return {
    status: msg.status,
    sections: { ...prev.sections, ...msg.sections },
    events: fresh.length > 0 ? [...prev.events, ...fresh].slice(-MAX_EVENTS) : prev.events,
  };
}

export function applyStatus(prev: TelemetryView, status: Status): TelemetryView {
  return { ...prev, status };
}
