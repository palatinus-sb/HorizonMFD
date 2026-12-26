import { HubConnectionState } from "@microsoft/signalr";
import { useEffect, useRef, useState } from "react";
import { EMPTY_VIEW, applySnapshot, applyStatus, applyUpdate, type TelemetryView } from "../telemetryMerge";
import type { SnapshotMessage, Status, UpdateMessage } from "../types";
import { noteStatus, startFrameClock, type FrameClock } from "./frameClock";
import { useHub, useHubEvent, type HubState } from "./HubProvider";

/**
 * Live telemetry from the viewer hub, asked for while the page that uses it is open: the same view
 * as `useTelemetry` (SSE). The `snapshot` that starts it replaces the view; `update` and `status`
 * are merged into it. An update may come before the snapshot: it carries whole sections, so it is
 * applied too.
 *
 * `frames` tracks when frames last arrived on this device's clock (frameClock.ts).
 */
export function useHubTelemetry(): TelemetryView & { hubState: HubState; frames: FrameClock } {
  const { connection, state } = useHub();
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

  // After the handlers above, so they are there for the snapshot. Again on every reconnect: the server
  // knows a new connection then.
  useEffect(() => {
    if (!connection || state !== "open") return;
    // Fails when the connection drops meanwhile: the next one asks again.
    connection.invoke("SubscribeTelemetry").catch(() => undefined);
    return () => {
      if (connection.state === HubConnectionState.Connected) connection.send("UnsubscribeTelemetry").catch(() => undefined);
    };
  }, [connection, state]);

  return { ...view, hubState: state, frames };
}
