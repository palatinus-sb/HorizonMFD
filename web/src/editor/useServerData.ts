import { useEffect, useState } from "react";
import { errorMessage, requestJson } from "../api";
import type { Schema } from "./schema";

// Data the editor reads once per page load: the telemetry schema (for the field picker), the key names
// the PC can send (for the key picker) and the actions the game offers (for the action picker). They
// change only with a new game build or app version.

interface Loaded<T> {
  data: T | null;
  error: string | null;
}

/** `keep`: whether an answer is good for the rest of the page load; asked again next time if not. */
function cachedFetch<T>(url: string, keep: (data: T) => boolean = () => true) {
  let promise: Promise<T> | null = null;
  return () => {
    promise ??= requestJson<T>(url);
    // A failed load may work on the next try (PC restarting).
    promise.then(
      (data) => {
        if (!keep(data)) promise = null;
      },
      () => {
        promise = null;
      },
    );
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
// The app's own list is only for while the game isn't running.
const loadGameActions = cachedFetch<GameActions>("/game-actions", (data) => data.source === "game");

export interface GameActionInfo {
  name: string;
  /** The game's action map, e.g. "spaceship_movement". */
  category: string;
  /** It takes how long to hold it. */
  holdable: boolean;
}

/** GET /game-actions: what the running game offers, or the list that came with the app. */
export interface GameActions {
  source: "game" | "bundled";
  actions: GameActionInfo[];
}

export function useGameActions(): Loaded<GameActions> {
  return useCached(loadGameActions);
}

export function useSchema(): Loaded<Schema> {
  return useCached(loadSchema);
}

/** The key names the PC can press (GET /input/keys), as a list and a set. */
export function useKeyNames(): { keys: string[] | null; known: ReadonlySet<string> | null; error: string | null } {
  const { data, error } = useCached(loadKeys);
  const known = data ? new Set(data.keys) : null;
  return { keys: data?.keys ?? null, known, error };
}
