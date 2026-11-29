import { useEffect, useState } from "react";
import type { PairStatus } from "../devices/types";

export type ClientKind = PairStatus["client"];

let cached: Promise<PairStatus | null> | null = null;

/** Who this browser is to the server (GET /pair/status), asked once per page load. */
function fetchPairStatus(): Promise<PairStatus | null> {
  cached ??= fetch("/pair/status", { cache: "no-store" })
    .then((res) => (res.ok ? (res.json() as Promise<PairStatus>) : Promise.reject(new Error(`HTTP ${res.status}`))))
    .catch(() => {
      cached = null;
      return null;
    });
  return cached;
}

/** This browser's pairing (GET /pair/status), null until known or when it can't be asked. */
export function usePairStatus(): PairStatus | null {
  const [status, setStatus] = useState<PairStatus | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchPairStatus().then((s) => {
      if (!cancelled) setStatus(s);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return status;
}

/**
 * "local" on the gaming PC, "paired" on a phone or tablet, null until known. Pages and links only the PC can
 * use are hidden from other devices (the server refuses them anyway, see AccessControl.cs).
 */
export function useClientKind(): ClientKind | null {
  const [kind, setKind] = useState<ClientKind | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchPairStatus().then((s) => {
      if (!cancelled) setKind(s?.client ?? "anonymous");
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return kind;
}
