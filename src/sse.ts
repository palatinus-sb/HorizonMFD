import type http from "node:http";
import { EVENTS_SECTION, type BufferedEvent, type SectionState, type TelemetryStore } from "./store.js";

/** Minimum time between pushed updates per client (frames arrive ~17 Hz). */
const FLUSH_INTERVAL_MS = 100;
/** Status heartbeat, also keeps idle connections alive through proxies. */
const HEARTBEAT_INTERVAL_MS = 1_000;

function send(res: http.ServerResponse, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/**
 * Serves GET /telemetry/stream as Server-Sent Events:
 *  - `snapshot` once on connect: { status, sections, events }
 *  - `update` (≤ 10 Hz, only when something changed): { status, sections: changed only, events: new only }
 *  - `status` every second: status
 */
export function handleTelemetryStream(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  store: TelemetryStore,
): void {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-store",
    Connection: "keep-alive",
    "Access-Control-Allow-Origin": "*",
    "X-Accel-Buffering": "no",
  });
  res.write("retry: 2000\n\n");

  const allSections = store.getAllSections();
  delete allSections[EVENTS_SECTION];
  send(res, "snapshot", { status: store.status, sections: allSections, events: store.getEvents() });

  const pendingSections = new Set<string>();
  let pendingEvents: BufferedEvent[] = [];
  let flushTimer: NodeJS.Timeout | null = null;
  let lastFlush = 0;

  const flush = () => {
    flushTimer = null;
    lastFlush = Date.now();
    const sections: Record<string, SectionState | undefined> = {};
    for (const name of pendingSections) sections[name] = store.getSection(name);
    send(res, "update", { status: store.status, sections, events: pendingEvents });
    pendingSections.clear();
    pendingEvents = [];
  };

  const unsubscribe = store.onChange((change) => {
    for (const name of change.sections) pendingSections.add(name);
    if (change.events.length > 0) pendingEvents.push(...change.events);
    if (flushTimer) return;
    const wait = Math.max(0, FLUSH_INTERVAL_MS - (Date.now() - lastFlush));
    flushTimer = setTimeout(flush, wait);
  });

  const heartbeat = setInterval(() => send(res, "status", store.status), HEARTBEAT_INTERVAL_MS);

  req.on("close", () => {
    unsubscribe();
    clearInterval(heartbeat);
    if (flushTimer) clearTimeout(flushTimer);
  });
}
