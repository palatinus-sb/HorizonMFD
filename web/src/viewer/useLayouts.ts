import { useEffect, useEffectEvent, useRef, useState } from "react";
import { settle } from "../api";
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

  const load = async () => {
    const result = await settle(fetchLayouts);
    if (result.ok) {
      setLayouts(result.value);
      setError(null);
    } else {
      setError(result.error);
    }
  };

  const onOpen = useEffectEvent(() => void load());
  useEffect(() => {
    if (state === "open") onOpen();
  }, [state]);
  useHubEvent<LayoutChanged>("layoutChanged", () => void load());

  return { layouts, error };
}

async function fetchLayouts(): Promise<LayoutSummary[]> {
  const res = await fetch("/layouts", { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return ((await res.json()) as { layouts: LayoutSummary[] }).layouts;
}

type FetchedLayout = { kind: "same" } | { kind: "missing" } | { kind: "layout"; layout: NormalizedLayout; etag: string | null };

/** A layout, unless it's still the version `etag` names. */
async function fetchLayoutIfChanged(id: string, etag: string | null): Promise<FetchedLayout> {
  const headers: HeadersInit = etag ? { "If-None-Match": etag } : {};
  const res = await fetch(`/layouts/${encodeURIComponent(id)}`, { headers, cache: "no-cache" });
  if (res.status === 304) return { kind: "same" };
  if (res.status === 404) return { kind: "missing" };
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { kind: "layout", layout: normalizeLayout(await res.json()), etag: res.headers.get("ETag") };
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

  const load = async () => {
    const requested = id;
    const fetched = await settle(() => fetchLayoutIfChanged(requested, etag.current));
    if (current.current !== requested) return;
    if (!fetched.ok) {
      setError(fetched.error);
      setStatus((s) => (s === "ready" ? s : "error"));
      return;
    }
    const got = fetched.value;
    if (got.kind === "same") return;
    if (got.kind === "missing") {
      etag.current = null;
      setStatus((s) => (s === "ready" ? "deleted" : "missing"));
      return;
    }
    etag.current = got.etag;
    setResult(got.layout);
    setStatus("ready");
    setError(null);
  };

  useEffect(() => {
    current.current = id;
    etag.current = null;
    setResult(null);
    setStatus("loading");
  }, [id]);

  const onOpen = useEffectEvent(() => void load());
  useEffect(() => {
    if (state === "open") onOpen();
  }, [state, id]);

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
