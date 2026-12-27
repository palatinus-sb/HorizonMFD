import { useEffect, useEffectEvent, useState } from "react";
import { requestJson, send, settle } from "../api";

// GET /settings/updates, POST /settings/updates/check and /install (server/src/HorizonMFD.Core/Http/UpdateEndpoints.cs).

/** What the updater knows, as of its last check (UpdateState in AppUpdates.cs). */
export interface UpdateState {
  /** False for copies that can't update themselves (dev and headless runs). */
  supported: boolean;
  installed: string | null;
  /** The choice in effect, also while the setting is automatic. */
  channel: "release" | "prerelease" | null;
  latestRelease: string | null;
  latestPrerelease: string | null;
  /** There is a pre-release newer than the latest release. */
  prereleaseIsNewer: boolean;
  /** A pre-release newer than the latest release is installed. */
  releaseIsOlder: boolean;
  phase: "idle" | "checking" | "downloading";
  downloading: string | null;
  /** The last check that succeeded since the app started. */
  checkedAt: string | null;
  /** Why the last check failed. */
  error: string | null;
  /** Downloaded, installed by a restart. */
  ready: { version: string; older: boolean } | null;
}

const POLL_MS = 2000;

/** The updater's state, followed while it checks or downloads. */
export function useUpdates() {
  const [state, setState] = useState<UpdateState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const result = await settle(() => requestJson<UpdateState>("/settings/updates"));
    if (result.ok) setState(result.value);
    setError(result.ok ? null : result.error);
  };

  const poll = useEffectEvent(() => void load());
  useEffect(() => poll(), []);

  const busy = state !== null && state.phase !== "idle";
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => poll(), POLL_MS);
    return () => clearInterval(timer);
  }, [busy]);

  const check = async () => {
    const result = await settle(() => requestJson<UpdateState>("/settings/updates/check", { method: "POST" }));
    if (result.ok) setState(result.value);
    setError(result.ok ? null : result.error);
  };

  /** Null when the install has started (the app then quits), else why not. */
  const install = async (): Promise<string | null> => {
    const result = await settle(() => send("/settings/updates/install", { method: "POST" }));
    return result.ok ? null : result.error;
  };

  return { state, error, load, check, install };
}
