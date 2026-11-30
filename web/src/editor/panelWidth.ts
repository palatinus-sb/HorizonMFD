import { useState } from "react";

// The editor's side panel width: dragged by its edge, kept in the browser between visits.

/** px. */
export const INSPECTOR_WIDTH = { min: 300, max: 560, default: 340 } as const;

const KEY = "sc-data-tunnel.editor.inspectorWidth";

export function clampWidth(width: number): number {
  if (!Number.isFinite(width)) return INSPECTOR_WIDTH.default;
  return Math.round(Math.min(INSPECTOR_WIDTH.max, Math.max(INSPECTOR_WIDTH.min, width)));
}

type Store = Pick<Storage, "getItem" | "setItem">;

/** The saved width, or the default when there is none (or it isn't a number). */
export function readStoredWidth(storage: Store | undefined): number {
  try {
    const raw = storage?.getItem(KEY);
    const n = raw == null || raw.trim() === "" ? NaN : Number(raw);
    return Number.isFinite(n) ? clampWidth(n) : INSPECTOR_WIDTH.default;
  } catch {
    return INSPECTOR_WIDTH.default;
  }
}

export function storeWidth(storage: Store | undefined, width: number): void {
  try {
    storage?.setItem(KEY, String(clampWidth(width)));
  } catch {
    // Private mode or storage full: the width just isn't remembered.
  }
}

const browserStorage = (): Store | undefined => (typeof localStorage === "undefined" ? undefined : localStorage);

/** The panel width. `setWidth` while dragging; `commit` saves it (once the drag ends). */
export function usePanelWidth() {
  const [width, setRaw] = useState(() => readStoredWidth(browserStorage()));
  const setWidth = (next: number) => setRaw(clampWidth(next));
  const commit = (next: number = width) => {
    const w = clampWidth(next);
    setRaw(w);
    storeWidth(browserStorage(), w);
  };
  const reset = () => commit(INSPECTOR_WIDTH.default);
  return { width, setWidth, commit, reset };
}
