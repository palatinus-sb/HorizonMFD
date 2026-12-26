import { useEffect, useEffectEvent, useRef, useState } from "react";
import { putLayout, settle } from "../api";
import { useHub, useHubEvent } from "../hub/HubProvider";
import { normalizeLayout } from "../layout/normalize";
import { isDirty, useEditor } from "./store";

export type LoadStatus = "loading" | "ready" | "missing" | "error";

/**
 * Something on the PC disagrees with this editor:
 * - `changed`: saved elsewhere while this editor has unsaved changes;
 * - `conflict`: a save was refused because of that;
 * - `deleted`: the layout is gone from the PC.
 */
export type RemoteChange = { kind: "changed" | "conflict" | "deleted" } | null;

interface LayoutChanged {
  id: string;
  etag: string | null;
  deleted: boolean;
}

type Fetched = { kind: "same" } | { kind: "missing" } | { kind: "layout"; etag: string | null; raw: unknown };

async function fetchLayout(id: string, ifNoneMatch: string | null): Promise<Fetched> {
  const headers: HeadersInit = ifNoneMatch ? { "If-None-Match": ifNoneMatch } : {};
  const res = await fetch(`/layouts/${encodeURIComponent(id)}`, { headers, cache: "no-cache" });
  if (res.status === 304) return { kind: "same" };
  if (res.status === 404) return { kind: "missing" };
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { kind: "layout", etag: res.headers.get("ETag"), raw: await res.json() };
}

/**
 * Loads a layout into the editor store and keeps it in step with the PC:
 * - a change made elsewhere (hub `layoutChanged`, or missed while disconnected) reloads it when
 *   there are no unsaved changes, and is reported when there are;
 * - saving sends the version it started from (If-Match), so it never silently replaces a newer one.
 */
export function useLayoutSync(id: string) {
  const { state: hubState } = useHub();
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [remote, setRemote] = useState<RemoteChange>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const savingRef = useRef(false);
  const currentId = useRef(id);

  const apply = (fetched: Extract<Fetched, { kind: "layout" }>) => {
    const { layout, warnings: found } = normalizeLayout(fetched.raw);
    useEditor.getState().load(layout, fetched.etag);
    setWarnings(found);
    setRemote(null);
    setSaveError(null);
    setStatus("ready");
  };

  const load = async () => {
    const requested = id;
    const fetched = await settle(() => fetchLayout(requested, null));
    if (currentId.current !== requested) return;
    if (!fetched.ok) {
      setError(fetched.error);
      setStatus((s) => (s === "ready" ? s : "error"));
    } else if (fetched.value.kind === "layout") {
      apply(fetched.value);
    } else {
      setStatus((s) => (s === "ready" ? s : "missing"));
    }
  };

  const onOpenLayout = useEffectEvent(() => void load());
  useEffect(() => {
    currentId.current = id;
    setStatus("loading");
    setRemote(null);
    onOpenLayout();
  }, [id]);

  /** Whether the PC has another version than the one this edit started from. */
  const check = async () => {
    const state = useEditor.getState();
    if (savingRef.current || state.layout?.id !== id) return;
    const result = await settle(() => fetchLayout(id, state.baseEtag));
    // Unreachable for now: the next change or reconnect checks again.
    if (!result.ok) return;
    const fetched = result.value;
    if (currentId.current !== id || savingRef.current) return;
    if (fetched.kind === "same") return;
    if (fetched.kind === "missing") setRemote({ kind: "deleted" });
    else if (isDirty(useEditor.getState())) setRemote({ kind: "changed" });
    else apply(fetched);
  };

  useHubEvent<LayoutChanged>("layoutChanged", (change) => {
    if (change.id === id && change.etag !== useEditor.getState().baseEtag) void check();
  });

  // After a reconnect a change may have been missed.
  const wasOpen = useRef(false);
  const onReconnected = useEffectEvent(() => void check());
  useEffect(() => {
    if (hubState === "open" && wasOpen.current === false && status === "ready") onReconnected();
    wasOpen.current = hubState === "open";
  }, [hubState, status]);

  /** Saves; `overwrite` replaces whatever is on the PC (after the user chose to). */
  const save = async (overwrite = false) => {
    const { layout, baseEtag } = useEditor.getState();
    if (!layout || savingRef.current || !layout.name.trim()) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    let saved = false;
    // putLayout doesn't throw: failures come back in the result.
    const result = await putLayout(layout, overwrite ? null : (baseEtag ?? "new"));
    if (useEditor.getState().layout?.id !== layout.id || currentId.current !== layout.id) {
      // Another layout was opened meanwhile: this one's result, good or bad, says nothing about it.
    } else if (result.ok) {
      useEditor.getState().markSaved(layout, result.etag);
      setRemote(null);
      saved = true;
    } else if (result.conflict) {
      setRemote({ kind: result.etag ? "conflict" : "deleted" });
    } else {
      setSaveError(result.status === 403 ? "Layouts can only be saved on the PC that runs StarMFD." : `Not saved: ${result.error}`);
    }
    savingRef.current = false;
    setSaving(false);
    // A change from elsewhere that came in during the save was skipped by check().
    if (saved) void check();
  };

  const dismissRemote = () => setRemote(null);

  return { status, error, warnings, remote, saving, saveError, load, save, dismissRemote };
}
