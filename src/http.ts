import http from "node:http";
import { handleTelemetryStream } from "./sse.js";
import { serveStatic } from "./static.js";
import { EVENTS_SECTION, type TelemetryStore } from "./store.js";

const DEBUG_PREFIX = "/debug/";
const ASSETS_PREFIX = "/assets/";

function sendJson(res: http.ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(payload);
}

/** Parses ?since= as epoch milliseconds or an ISO date string. */
function parseSince(raw: string | null): number | undefined | null {
  if (raw === null || raw === "") return undefined;
  const asNumber = Number(raw);
  if (Number.isFinite(asNumber)) return asNumber;
  const asDate = Date.parse(raw);
  return Number.isNaN(asDate) ? null : asDate;
}

/** Maps both proto field names and kebab-case aliases (force-feedback) to section names. */
function buildSectionLookup(names: readonly string[]): Map<string, string> {
  const lookup = new Map<string, string>();
  for (const name of names) {
    lookup.set(name.toLowerCase(), name);
    lookup.set(name.toLowerCase().replaceAll("_", "-"), name);
  }
  return lookup;
}

export function createHttpServer(store: TelemetryStore, webDir: string): http.Server {
  const sectionLookup = buildSectionLookup(store.sectionNames);

  return http.createServer((req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers": "*",
      });
      res.end();
      return;
    }
    if (req.method !== "GET") {
      sendJson(res, 405, { error: "Method not allowed" });
      return;
    }

    const url = new URL(req.url ?? "/", "http://localhost");
    const parts = url.pathname.split("/").filter(Boolean);

    if (url.pathname === "/debug") {
      res.writeHead(302, { Location: DEBUG_PREFIX });
      res.end();
      return;
    }
    // The web app is built with base "/": its files are under /assets/, and /debug/* is a client
    // route that loads index.html.
    if (url.pathname.startsWith(DEBUG_PREFIX)) {
      serveStatic(res, webDir, "", sendJson);
      return;
    }
    if (url.pathname.startsWith(ASSETS_PREFIX)) {
      serveStatic(res, webDir, url.pathname.slice(1), sendJson);
      return;
    }

    if (url.pathname === "/telemetry/stream") {
      handleTelemetryStream(req, res, store);
      return;
    }

    if (parts.length === 0) {
      sendJson(res, 200, {
        endpoints: [
          DEBUG_PREFIX,
          "/status",
          "/telemetry",
          "/telemetry/stream",
          ...store.sectionNames.map((n) => `/telemetry/${n.replaceAll("_", "-")}`),
        ],
      });
      return;
    }

    if (parts[0] === "status" && parts.length === 1) {
      sendJson(res, 200, store.status);
      return;
    }

    if (parts[0] === "telemetry") {
      if (parts.length === 1) {
        sendJson(res, 200, { status: store.status, sections: store.getAllSections() });
        return;
      }
      if (parts.length === 2) {
        const section = sectionLookup.get(decodeURIComponent(parts[1]).toLowerCase());
        if (!section) {
          sendJson(res, 404, { error: `Unknown section "${parts[1]}"`, sections: store.sectionNames });
          return;
        }
        if (section === EVENTS_SECTION) {
          const since = parseSince(url.searchParams.get("since"));
          if (since === null) {
            sendJson(res, 400, { error: "Invalid 'since' (use epoch ms or an ISO date)" });
            return;
          }
          sendJson(res, 200, { events: store.getEvents(since), connected: store.status.connected });
          return;
        }
        sendJson(res, 200, { ...store.getSection(section), connected: store.status.connected });
        return;
      }
    }

    sendJson(res, 404, { error: "Not found" });
  });
}
