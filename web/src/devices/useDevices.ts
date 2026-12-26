import { useEffect, useEffectEvent, useRef, useState } from "react";
import { GUARD_HEADER, settle } from "../api";
import type { DevicesInfo, PairingCode } from "./types";

/** Polls the paired devices and the pairing code, and starts pairing or revokes devices. */
export function useDevices(intervalMs = 2000) {
  const [info, setInfo] = useState<DevicesInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** True when the server says this page is only for the gaming PC. */
  const [forbidden, setForbidden] = useState(false);
  const cancelled = useRef(false);

  const load = async () => {
    const result = await settle(async () => {
      const res = await fetch("/devices/list", { cache: "no-store" });
      if (res.status === 403) return "forbidden" as const;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as DevicesInfo;
    });
    if (cancelled.current) return;
    if (!result.ok) {
      setError(result.error);
    } else if (result.value === "forbidden") {
      setForbidden(true);
    } else {
      setInfo(result.value);
      setError(null);
      setForbidden(false);
    }
  };

  const poll = useEffectEvent(() => void load());
  useEffect(() => {
    cancelled.current = false;
    poll();
    const timer = setInterval(() => poll(), intervalMs);
    return () => {
      cancelled.current = true;
      clearInterval(timer);
    };
  }, [intervalMs]);

  const startPairing = async (): Promise<PairingCode | string> => {
    const result = await settle(async () => {
      const res = await fetch("/devices/pairing", { method: "POST", headers: GUARD_HEADER });
      const body = (await res.json()) as PairingCode & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      return body;
    });
    if (!result.ok) return result.error;
    const body = result.value;
    setInfo((current) => (current ? { ...current, pairing: { code: body.code, expiresAt: body.expiresAt } } : current));
    return body;
  };

  /** Null when revoked, else the error. */
  const revoke = async (id: string): Promise<string | null> => {
    const result = await settle(async () => {
      const res = await fetch(`/devices/${encodeURIComponent(id)}`, { method: "DELETE", headers: GUARD_HEADER });
      if (!res.ok && res.status !== 404) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
    });
    if (!result.ok) return result.error;
    await load();
    return null;
  };

  return { info, error, forbidden, startPairing, revoke };
}
