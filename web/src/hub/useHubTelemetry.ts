import { useRef, useState } from "react";
import { EMPTY_VIEW, applySnapshot, applyStatus, applyUpdate, type TelemetryView } from "../telemetryMerge";
import type { SnapshotMessage, Status, UpdateMessage } from "../types";
import { noteStatus, startFrameClock, type FrameClock } from "./frameClock";
import { useHub, useHubEvent, type HubState } from "./HubProvider";

/**
 * Live telemetry from the viewer hub: the same view as `useTelemetry` (SSE). A connection's
 * `snapshot` replaces the view; `update` and `status` are merged into it.
 *
 * Updates are applied even before a snapshot has arrived. Each one carries whole sections, so
 * the view fills in from the next frame even if this page missed its snapshot (it subscribed after
 * the connection opened). Ignoring them until a snapshot came left such a page without data for
 * good, and every bound value looked stale.
 *
 * `frames` tracks when frames last arrived on this device's clock (frameClock.ts).
 */
export function useHubTelemetry(): TelemetryView & { hubState: HubState; frames: FrameClock } {
  const { state } = useHub();
  const [view, setView] = useState<TelemetryView>(EMPTY_VIEW);
  const [frames, setFrames] = useState<FrameClock>(() => startFrameClock(Date.now()));
  const latest = useRef<TelemetryView>(EMPTY_VIEW);

  const publish = (next: TelemetryView) => {
    latest.current = next;
    setView(next);
    const now = Date.now();
    setFrames((clock) => noteStatus(clock, next.status, now));
  };

  useHubEvent<SnapshotMessage>("snapshot", (msg) => publish(applySnapshot(msg)));
  useHubEvent<UpdateMessage>("update", (msg) => publish(applyUpdate(latest.current, msg)));
  useHubEvent<Status>("status", (status) => publish(applyStatus(latest.current, status)));

  return { ...view, hubState: state, frames };
}
