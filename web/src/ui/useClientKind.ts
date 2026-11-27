import { useEffect, useState } from "react";
import type { PairStatus } from "../devices/types";

export type ClientKind = PairStatus["client"];

let cached: Promise<ClientKind> | null = null;

/** Who this browser is to the server (GET /pair/status), asked once per page load. */
function fetchClientKind(): Promise<ClientKind> {
  cached ??= fetch("/pair/status", { cache: "no-store" })
    .then((res) => (res.ok ? (res.json() as Promise<PairStatus>) : Promise.reject(new Error(`HTTP ${res.status}`))))
    .then((body) => body.client)
    .catch(() => {
      cached = null;
      return "anonymous" as const;
    });
  return cached;
}

/**
 * "local" on the gaming PC, "paired" on a phone or tablet, null until known. Pages and links only the PC can
 * use are hidden from other devices (the server refuses them anyway, see AccessControl.cs).
 */
export function useClientKind(): ClientKind | null {
  const [kind, setKind] = useState<ClientKind | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchClientKind().then((k) => {
      if (!cancelled) setKind(k);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return kind;
}
