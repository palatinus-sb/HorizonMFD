import { useCallback, useEffect, useRef, useState } from "react";
import { GUARD_HEADER, errorMessage } from "../api";
import type { DevicesInfo, PairingCode } from "./types";

/** Polls the paired devices and the pairing code, and starts pairing or revokes devices. */
export function useDevices(intervalMs = 2000) {
  const [info, setInfo] = useState<DevicesInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** True when the server says this page is only for the gaming PC. */
  const [forbidden, setForbidden] = useState(false);
  const cancelled = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/devices/list", { cache: "no-store" });
      if (res.status === 403) {
        if (!cancelled.current) setForbidden(true);
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as DevicesInfo;
      if (!cancelled.current) {
        setInfo(body);
        setError(null);
        setForbidden(false);
      }
    } catch (e) {
      if (!cancelled.current) setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    cancelled.current = false;
    void load();
    const timer = setInterval(load, intervalMs);
    return () => {
      cancelled.current = true;
      clearInterval(timer);
    };
  }, [load, intervalMs]);

  const startPairing = useCallback(async (): Promise<PairingCode | string> => {
    try {
      const res = await fetch("/devices/pairing", { method: "POST", headers: GUARD_HEADER });
      const body = (await res.json()) as PairingCode & { error?: string };
      if (!res.ok) return body.error ?? `HTTP ${res.status}`;
      setInfo((current) => (current ? { ...current, pairing: { code: body.code, expiresAt: body.expiresAt } } : current));
      return body;
    } catch (e) {
      return errorMessage(e);
    }
  }, []);

  /** Null when revoked, else the error. */
  const revoke = useCallback(
    async (id: string): Promise<string | null> => {
      try {
        const res = await fetch(`/devices/${encodeURIComponent(id)}`, { method: "DELETE", headers: GUARD_HEADER });
        if (!res.ok && res.status !== 404) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          return body.error ?? `HTTP ${res.status}`;
        }
        await load();
        return null;
      } catch (e) {
        return errorMessage(e);
      }
    },
    [load],
  );

  return { info, error, forbidden, startPairing, revoke };
}
