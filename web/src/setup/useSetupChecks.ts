import { useEffect, useState } from "react";
import type { SetupFixResult, SetupReport } from "./types";
import { requestJson, settle } from "../api";

/** Polls the setup checks, and applies fixes. */
export function useSetupChecks(intervalMs = 2000) {
  const [report, setReport] = useState<SetupReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const result = await settle(() => requestJson<SetupReport>("/setup/checks"));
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
    const result = await postFix(id);
    if (result.report) setReport(result.report);
    return result;
  };

  return { report, error, applyFix };
}

async function postFix(id: string): Promise<SetupFixResult> {
  const sent = await settle(() => requestJson<SetupFixResult>(`/setup/fixes/${encodeURIComponent(id)}`, { method: "POST" }));
  if (sent.ok) return sent.value;
  // A fix that didn't work answers with its result too.
  const { message, report } = sent.body as Partial<SetupFixResult>;
  return { ok: false, message: message ?? sent.error, report };
}
