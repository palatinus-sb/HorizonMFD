import { useEffect, useRef, useState } from "react";
import { EMPTY_VIEW, applySnapshot, applyStatus, applyUpdate, type TelemetryView } from "../telemetryMerge";
import type { SnapshotMessage, Status, UpdateMessage } from "../types";
import { useHub, useHubEvent, type HubState } from "./HubProvider";

/**
 * Live telemetry from the viewer hub: the same view as `useTelemetry` (SSE). Updates that arrive
 * before a connection's snapshot are ignored, since the snapshot already includes them.
 */
export function useHubTelemetry(): TelemetryView & { hubState: HubState } {
  const { state } = useHub();
  const [view, setView] = useState<TelemetryView>(EMPTY_VIEW);
  const latest = useRef<TelemetryView>(EMPTY_VIEW);
  const hasSnapshot = useRef(false);

  // Every (re)connection starts with a new snapshot.
  useEffect(() => {
    if (state !== "open") hasSnapshot.current = false;
  }, [state]);

  const publish = (next: TelemetryView) => {
    latest.current = next;
    setView(next);
  };

  useHubEvent<SnapshotMessage>("snapshot", (msg) => {
    hasSnapshot.current = true;
    publish(applySnapshot(msg));
  });
  useHubEvent<UpdateMessage>("update", (msg) => {
    if (hasSnapshot.current) publish(applyUpdate(latest.current, msg));
  });
  useHubEvent<Status>("status", (status) => {
    if (hasSnapshot.current) publish(applyStatus(latest.current, status));
  });

  return { ...view, hubState: state };
}
