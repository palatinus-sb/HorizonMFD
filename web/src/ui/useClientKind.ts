import { useEffect, useState } from "react";
import type { PairStatus } from "../devices/types";

export type ClientKind = PairStatus["client"];

/** Who this browser is to the server now (GET /pair/status). */
export async function fetchPairStatus(): Promise<PairStatus> {
  const res = await fetch("/pair/status", { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as PairStatus;
}

/** The answer for this page load; null when it couldn't be asked. */
let cached: Promise<PairStatus | null> | null = null;

function cachedPairStatus(): Promise<PairStatus | null> {
  cached ??= fetchPairStatus().catch(() => {
    cached = null;
    return null;
  });
  return cached;
}

/** After this browser paired or was turned away: the next page asks again. */
export function forgetPairStatus(): void {
  cached = null;
}

/** The answer once it's there (`status` null when it couldn't be asked), undefined until then. */
function useAnswer(): { status: PairStatus | null } | undefined {
  const [answer, setAnswer] = useState<{ status: PairStatus | null }>();
  useEffect(() => {
    let cancelled = false;
    void cachedPairStatus().then((status) => {
      if (!cancelled) setAnswer({ status });
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return answer;
}

/** This browser's pairing, null until known or when it can't be asked. */
export function usePairStatus(): PairStatus | null {
  return useAnswer()?.status ?? null;
}

/**
 * "local" on the gaming PC, "paired" on a phone or tablet, null until known. Pages and links only the PC can
 * use are hidden from other devices (the server refuses them anyway, see AccessControl.cs).
 */
export function useClientKind(): ClientKind | null {
  const answer = useAnswer();
  return answer ? (answer.status?.client ?? "anonymous") : null;
}
