import { useCallback, useEffect, useRef, useState } from "react";
import { EMPTY_VIEW, applySnapshot, applyStatus, applyUpdate, type TelemetryView } from "./telemetryMerge";
import type { SnapshotMessage, Status, UpdateMessage } from "./types";

export type { TelemetryView } from "./telemetryMerge";

const STREAM_URL = "/telemetry/stream";

export type StreamState = "connecting" | "open" | "error";

/**
 * Subscribes to the server's SSE telemetry stream. While paused, data keeps being received
 * into a ref but the rendered view is frozen; resuming shows the latest state immediately.
 */
export function useTelemetry() {
  const [view, setView] = useState<TelemetryView>(EMPTY_VIEW);
  const [streamState, setStreamState] = useState<StreamState>("connecting");
  const [paused, setPaused] = useState(false);

  const latest = useRef<TelemetryView>(EMPTY_VIEW);
  const pausedRef = useRef(false);

  useEffect(() => {
    const source = new EventSource(STREAM_URL);

    const publish = (next: TelemetryView) => {
      latest.current = next;
      if (!pausedRef.current) setView(next);
    };

    const onSnapshot = (e: MessageEvent<string>) => publish(applySnapshot(JSON.parse(e.data) as SnapshotMessage));
    const onUpdate = (e: MessageEvent<string>) => publish(applyUpdate(latest.current, JSON.parse(e.data) as UpdateMessage));
    const onStatus = (e: MessageEvent<string>) => publish(applyStatus(latest.current, JSON.parse(e.data) as Status));

    source.addEventListener("snapshot", onSnapshot);
    source.addEventListener("update", onUpdate);
    source.addEventListener("status", onStatus);
    source.onopen = () => setStreamState("open");
    source.onerror = () => setStreamState(source.readyState === EventSource.CLOSED ? "error" : "connecting");

    return () => source.close();
  }, []);

  const togglePause = useCallback(() => {
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
    if (!pausedRef.current) setView(latest.current);
  }, []);

  return { ...view, streamState, paused, togglePause };
}

/** Re-renders periodically so relative times ("2.3s ago") stay current. */
export function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function formatAge(iso: string | null, now: number): string {
  if (!iso) return "never";
  const seconds = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (seconds < 60) return `${seconds.toFixed(1)}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  return `${Math.floor(seconds / 3600)}h ago`;
}
