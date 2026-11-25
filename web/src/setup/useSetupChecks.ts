import { useCallback, useEffect, useState } from "react";
import type { SetupFixResult, SetupReport } from "./types";

/** Required on every fix request (the server rejects writes without it, see LocalWriteGuard.cs). */
const GUARD_HEADER = { "X-Sc-Data-Tunnel": "1" };

/** Polls the setup checks, and applies fixes. */
export function useSetupChecks(intervalMs = 2000) {
  const [report, setReport] = useState<SetupReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch("/setup/checks", { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as SetupReport;
        if (!cancelled) {
          setReport(body);
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    };
    void load();
    const timer = setInterval(load, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [intervalMs]);

  const applyFix = useCallback(async (id: string): Promise<SetupFixResult> => {
    try {
      const res = await fetch(`/setup/fixes/${encodeURIComponent(id)}`, { method: "POST", headers: GUARD_HEADER });
      const body = (await res.json()) as Partial<SetupFixResult> & { error?: string };
      if (body.report) setReport(body.report);
      return { ok: res.ok && !!body.ok, message: body.message ?? body.error ?? `HTTP ${res.status}` };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
  }, []);

  return { report, error, applyFix };
}
