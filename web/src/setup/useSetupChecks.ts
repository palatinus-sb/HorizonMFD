import { useEffect, useState } from "react";
import type { SetupFixResult, SetupReport } from "./types";
import { GUARD_HEADER, settle } from "../api";

/** Polls the setup checks, and applies fixes. */
export function useSetupChecks(intervalMs = 2000) {
  const [report, setReport] = useState<SetupReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const result = await settle(fetchChecks);
      if (cancelled) return;
      if (result.ok) {
        setReport(result.value);
        setError(null);
      } else {
        setError(result.error);
      }
    };
    void load();
    const timer = setInterval(load, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [intervalMs]);

  const applyFix = async (id: string): Promise<SetupFixResult> => {
    const result = await settle(() => postFix(id));
    if (!result.ok) return { ok: false, message: result.error };
    if (result.value.report) setReport(result.value.report);
    return result.value;
  };

  return { report, error, applyFix };
}

async function fetchChecks(): Promise<SetupReport> {
  const res = await fetch("/setup/checks", { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as SetupReport;
}

async function postFix(id: string): Promise<SetupFixResult> {
  const res = await fetch(`/setup/fixes/${encodeURIComponent(id)}`, { method: "POST", headers: GUARD_HEADER });
  const body = (await res.json()) as Partial<SetupFixResult> & { error?: string };
  return { ok: res.ok && !!body.ok, message: body.message ?? body.error ?? `HTTP ${res.status}`, report: body.report };
}
