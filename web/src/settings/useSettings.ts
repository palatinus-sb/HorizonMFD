import { useEffect, useEffectEvent, useRef, useState } from "react";
import { GUARD_HEADER, errorMessage, settle } from "../api";

// GET/PUT /settings/values and POST /settings/restart (server/src/ScDataTunnel.Core/Http/SettingsEndpoints.cs).

/** The settings the page edits (SettingsEdit.cs). */
export interface SettingsValues {
  grpcAddress: string;
  channel: string;
  gameDir: string | null;
  httpHost: string;
  httpPort: number;
  bringGameToFront: boolean;
  checkForUpdates: boolean;
  /** A Windows notification when the tray app starts (not when it starts with Windows). */
  notifyOnStart: boolean;
  /** Skip the focus check: presses go to whichever window is in front. */
  sendWhenNotFocused: boolean;
  /** Refuse keys that act on Windows (SystemKeys.cs): power, sleep, the Windows keys and Ctrl+Esc. */
  blockSystemKeys: boolean;
  /** Channel → which protos decode its telemetry (ProtoSourceMode.cs). Channels left out are automatic. */
  protoSources: Record<string, ProtoSourceMode>;
}

export type ProtoSourceMode = "auto" | "reflection" | "exe" | "bundled";

export type SettingName = keyof SettingsValues;

/** How the page names each setting. */
export const SETTING_LABELS: Record<SettingName, string> = {
  grpcAddress: "Game telemetry address",
  channel: "Channel",
  gameDir: "Game folder",
  httpHost: "LAN access",
  httpPort: "Port",
  bringGameToFront: "Bring the game to the front",
  checkForUpdates: "Check for updates",
  notifyOnStart: "Notification on start",
  sendWhenNotFocused: "Send key presses when the game isn't the active window",
  blockSystemKeys: "Block system keys",
  protoSources: "Telemetry source",
};

export interface SettingsInfo {
  /** As in settings.json. */
  file: SettingsValues;
  /** What the app runs on now. */
  running: SettingsValues;
  /** What a restart would run on (the file with environment variables applied). */
  next: SettingsValues;
  /** Setting → the environment variable that overrides it. */
  envOverrides: Partial<Record<SettingName, string>>;
  /** Saved settings that wait for a restart. */
  restartPending: SettingName[];
  liveSettings: SettingName[];
  canRestart: boolean;
  path: string;
}

export type SaveResult =
  | { ok: true; restartRequired: SettingName[]; warnings: string[] }
  | { ok: false; error: string; errors?: Partial<Record<SettingName, string>> };

/** The settings as stored on the PC, and saving and restarting. Only this PC may use them. */
export function useSettings() {
  const [info, setInfo] = useState<SettingsInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const alive = useRef(true);

  const load = async (): Promise<SettingsInfo | null> => {
    const result = await settle(fetchSettings);
    if (!alive.current) return result.ok && result.value !== "forbidden" ? result.value : null;
    if (!result.ok) {
      setError(result.error);
      return null;
    }
    if (result.value === "forbidden") {
      setForbidden(true);
      return null;
    }
    setInfo(result.value);
    setError(null);
    return result.value;
  };

  const loadFirst = useEffectEvent(() => void load());
  useEffect(() => {
    alive.current = true;
    loadFirst();
    return () => {
      alive.current = false;
    };
  }, []);

  const save = async (values: SettingsValues): Promise<SaveResult> => {
    const result = await putSettings(values);
    if (result.ok) await load();
    return result;
  };

  return { info, error, forbidden, load, save, restart: postRestart };
}

async function fetchSettings(): Promise<SettingsInfo | "forbidden"> {
  const res = await fetch("/settings/values", { cache: "no-store" });
  if (res.status === 403) return "forbidden";
  const body = (await res.json()) as SettingsInfo & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body;
}

async function putSettings(values: SettingsValues): Promise<SaveResult> {
  try {
    const res = await fetch("/settings/values", {
      method: "PUT",
      headers: { ...GUARD_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    const body = (await res.json().catch(() => ({}))) as Partial<SaveResult> & { error?: string; errors?: Partial<Record<SettingName, string>> };
    if (!res.ok) return { ok: false, error: body.error ?? `HTTP ${res.status}`, errors: body.errors };
    return { ok: true, restartRequired: (body as { restartRequired?: SettingName[] }).restartRequired ?? [], warnings: (body as { warnings?: string[] }).warnings ?? [] };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

/** Null when the restart has started, else why not. */
async function postRestart(): Promise<string | null> {
  try {
    const res = await fetch("/settings/restart", { method: "POST", headers: GUARD_HEADER });
    if (res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return body.error ?? `HTTP ${res.status}`;
  } catch (e) {
    return errorMessage(e);
  }
}

/** The address of this page once the app runs on `next`: the port may change. */
export function addressAfterRestart(next: SettingsValues, location: Location): string {
  return `${location.protocol}//${location.hostname}:${next.httpPort}/settings`;
}

/**
 * Waits until the app answers /status at `origin` after a restart, up to `timeoutMs`. On the same
 * address the old copy must be seen gone first, so its last answers aren't taken for the new one's.
 */
export async function waitForApp(origin: string, sameAddress: boolean, timeoutMs = 60_000, isCancelled: () => boolean = () => false): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  let wentDown = !sameAddress;
  while (Date.now() < until && !isCancelled()) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const res = await fetch(`${origin}/status`, { cache: "no-store" });
      if (res.ok && wentDown) return true;
      if (!res.ok) wentDown = true;
    } catch {
      wentDown = true;
    }
  }
  return false;
}
