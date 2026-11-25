import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "../api";
import { useHub, useHubEvent } from "../hub/HubProvider";
import { normalizeLayout, type NormalizedLayout } from "../layout/normalize";
import type { LayoutSummary } from "../layout/types";

interface LayoutChanged {
  id: string;
  etag: string | null;
  deleted: boolean;
}

/** The layout list, fetched again whenever a layout changes or the hub reconnects. */
export function useLayouts() {
  const { state } = useHub();
  const [layouts, setLayouts] = useState<LayoutSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/layouts", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { layouts: LayoutSummary[] };
      setLayouts(body.layouts);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    if (state === "open") void load();
  }, [state, load]);
  useHubEvent<LayoutChanged>("layoutChanged", () => void load());

  return { layouts, error };
}

export type LayoutStatus = "loading" | "ready" | "missing" | "deleted" | "error";

/**
 * One layout, fetched again when the hub says it changed (saved, edited on disk, deleted) and after
 * a reconnect, when a change may have been missed. Conditional requests keep the refetch cheap.
 */
export function useLayout(id: string) {
  const { state } = useHub();
  const [result, setResult] = useState<NormalizedLayout | null>(null);
  const [status, setStatus] = useState<LayoutStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const etag = useRef<string | null>(null);
  const current = useRef(id);

  const load = useCallback(async () => {
    const requested = id;
    try {
      const headers: HeadersInit = etag.current ? { "If-None-Match": etag.current } : {};
      const res = await fetch(`/layouts/${encodeURIComponent(requested)}`, { headers, cache: "no-cache" });
      if (current.current !== requested) return;
      if (res.status === 304) return;
      if (res.status === 404) {
        etag.current = null;
        setStatus((s) => (s === "ready" ? "deleted" : "missing"));
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      etag.current = res.headers.get("ETag");
      setResult(normalizeLayout(await res.json()));
      setStatus("ready");
      setError(null);
    } catch (e) {
      if (current.current !== requested) return;
      setError(errorMessage(e));
      setStatus((s) => (s === "ready" ? s : "error"));
    }
  }, [id]);

  useEffect(() => {
    current.current = id;
    etag.current = null;
    setResult(null);
    setStatus("loading");
  }, [id]);

  useEffect(() => {
    if (state === "open") void load();
  }, [state, load]);

  useHubEvent<LayoutChanged>("layoutChanged", (change) => {
    if (change.id !== id) return;
    if (change.deleted) {
      etag.current = null;
      setStatus("deleted");
      return;
    }
    if (change.etag !== etag.current) void load();
  });

  return { layout: result?.layout ?? null, warnings: result?.warnings ?? [], status, error };
}
