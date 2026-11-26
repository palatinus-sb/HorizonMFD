import { useEffect, useMemo, useState } from "react";
import { errorMessage } from "../api";
import type { Schema } from "./schema";

// Data the editor reads once per page load: the telemetry schema (for the field picker) and the key
// names the PC can send (for the key picker). Both change only with a new game build or app version.

interface Loaded<T> {
  data: T | null;
  error: string | null;
}

function cachedFetch<T>(url: string) {
  let promise: Promise<T> | null = null;
  return () => {
    promise ??= fetch(url, { cache: "no-store" }).then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as T;
    });
    // A failed load may work on the next try (PC restarting).
    promise.catch(() => {
      promise = null;
    });
    return promise;
  };
}

function useCached<T>(load: () => Promise<T>): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>({ data: null, error: null });
  useEffect(() => {
    let live = true;
    load().then(
      (data) => live && setState({ data, error: null }),
      (e: unknown) => live && setState({ data: null, error: errorMessage(e) }),
    );
    return () => {
      live = false;
    };
  }, [load]);
  return state;
}

const loadSchema = cachedFetch<Schema>("/schema");
const loadKeys = cachedFetch<{ keys: string[]; modifiers: string[] }>("/input/keys");

export function useSchema(): Loaded<Schema> {
  return useCached(loadSchema);
}

/** The key names the PC can press (GET /input/keys), as a list and a set. */
export function useKeyNames(): { keys: string[] | null; known: ReadonlySet<string> | null; error: string | null } {
  const { data, error } = useCached(loadKeys);
  const known = useMemo(() => (data ? new Set(data.keys) : null), [data]);
  return { keys: data?.keys ?? null, known, error };
}
