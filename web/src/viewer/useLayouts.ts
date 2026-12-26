import { useEffect, useEffectEvent, useRef, useState } from "react";
import { fetchLayout, listLayouts, settle } from "../api";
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
    const result = await settle(listLayouts);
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
    const fetched = await settle(() => fetchLayout(requested, etag.current));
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
    setResult(normalizeLayout(got.raw));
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
