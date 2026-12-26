import { useEffect, useEffectEvent, useRef, useState } from "react";
import { requestJson, send, settle } from "../api";
import type { DevicesInfo, PairingCode } from "./types";

/** Polls the paired devices and the pairing code, and starts pairing, and changes or revokes devices. */
export function useDevices(intervalMs = 2000) {
  const [info, setInfo] = useState<DevicesInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** True when the server says this page is only for the gaming PC. */
  const [forbidden, setForbidden] = useState(false);
  const cancelled = useRef(false);

  const load = async () => {
    const result = await settle(() => requestJson<DevicesInfo>("/devices/list"));
    if (cancelled.current) return;
    if (result.ok) {
      setInfo(result.value);
      setError(null);
      setForbidden(false);
    } else if (result.status === 403) {
      setForbidden(true);
    } else {
      setError(result.error);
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
    const result = await settle(() => requestJson<PairingCode>("/devices/pairing", { method: "POST" }));
    if (!result.ok) return result.error;
    const body = result.value;
    setInfo((current) => (current ? { ...current, pairing: { code: body.code, expiresAt: body.expiresAt } } : current));
    return body;
  };

  /** Null when revoked, else the error. */
  const revoke = async (id: string): Promise<string | null> => {
    const result = await settle(() => send(`/devices/${encodeURIComponent(id)}`, { method: "DELETE" }));
    // 404: it's gone already.
    if (!result.ok && result.status !== 404) return result.error;
    await load();
    return null;
  };

  /** Null when saved, else the error. */
  const allowAnyKey = async (id: string, anyKey: boolean): Promise<string | null> => {
    const result = await settle(() => send(`/devices/${encodeURIComponent(id)}`, { method: "PUT", json: { anyKey } }));
    await load();
    return result.ok ? null : result.error;
  };

  return { info, error, forbidden, startPairing, revoke, allowAnyKey };
}
