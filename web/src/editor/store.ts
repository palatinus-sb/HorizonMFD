import { temporal } from "zundo";
import { create, useStore } from "zustand";
import type { Layout, Page, Widget } from "../layout/types";
import { findWidget } from "./ops";

/** Changes to the same field this close together are one undo step (typing a name). */
const COALESCE_MS = 1000;
const HISTORY_LIMIT = 100;

interface EditorState {
  /** The layout being edited; null until loaded. */
  layout: Layout | null;
  /** The version on the PC this edit started from (ETag), for the conflict check when saving. */
  baseEtag: string | null;
  /** The layout as last loaded or saved, to tell whether there are unsaved changes. */
  saved: Layout | null;
  pageId: string;
  selectedId: string | null;

  /** Starts editing a layout as loaded from the PC: no unsaved changes, no undo history. */
  load: (layout: Layout, etag: string | null) => void;
  /**
   * Applies an edit (one of ops.ts). An edit that returns the same layout changes nothing. Edits
   * with the same `coalesce` key in a quick run (typing into a field) are one undo step.
   */
  apply: (edit: (layout: Layout) => Layout, coalesce?: string) => void;
  markSaved: (layout: Layout, etag: string | null) => void;
  setPage: (pageId: string) => void;
  select: (widgetId: string | null) => void;
}

let lastCoalesce: { key: string; at: number } | null = null;

export const useEditor = create<EditorState>()(
  temporal(
    (set, get) => ({
      layout: null,
      baseEtag: null,
      saved: null,
      pageId: "",
      selectedId: null,

      load: (layout, etag) => {
        const history = useEditor.temporal.getState();
        history.pause();
        const { pageId, selectedId } = get();
        set({
          layout,
          saved: layout,
          baseEtag: etag,
          // Keep the page and selection over a reload, where they still exist.
          pageId: layout.pages.some((p) => p.id === pageId) ? pageId : (layout.pages[0]?.id ?? ""),
          selectedId: selectedId && findWidget(layout, selectedId) ? selectedId : null,
        });
        history.clear();
        history.resume();
        lastCoalesce = null;
      },

      apply: (edit, coalesce) => {
        const current = get().layout;
        if (!current) return;
        const next = edit(current);
        if (next === current) return;
        const now = Date.now();
        const merge = coalesce !== undefined && lastCoalesce?.key === coalesce && now - lastCoalesce.at < COALESCE_MS;
        lastCoalesce = coalesce !== undefined ? { key: coalesce, at: now } : null;
        const history = useEditor.temporal.getState();
        if (merge) history.pause();
        set({ layout: next });
        if (merge) history.resume();
      },

      markSaved: (layout, etag) => set({ saved: layout, baseEtag: etag }),
      setPage: (pageId) => set({ pageId, selectedId: null }),
      select: (selectedId) => set({ selectedId }),
    }),
    {
      // Only the layout is history: selecting or switching pages isn't an undo step.
      partialize: (state) => ({ layout: state.layout }),
      equality: (past, current) => past.layout === current.layout,
      limit: HISTORY_LIMIT,
    },
  ),
);

export function undo() {
  lastCoalesce = null;
  useEditor.temporal.getState().undo();
}

export function redo() {
  lastCoalesce = null;
  useEditor.temporal.getState().redo();
}

export function useHistory() {
  const canUndo = useStore(useEditor.temporal, (s) => s.pastStates.length > 0);
  const canRedo = useStore(useEditor.temporal, (s) => s.futureStates.length > 0);
  return { canUndo, canRedo };
}

/** Whether the layout differs from the one on the PC (as last loaded or saved). */
export function isDirty(state: Pick<EditorState, "layout" | "saved">): boolean {
  if (state.layout === state.saved) return false;
  return JSON.stringify(state.layout) !== JSON.stringify(state.saved);
}

/** The page shown: the chosen one, or the first when it is gone (undo of an added page). */
export function currentPage(state: Pick<EditorState, "layout" | "pageId">): Page | undefined {
  return state.layout?.pages.find((p) => p.id === state.pageId) ?? state.layout?.pages[0];
}

/** The selected widget, if it is still on the current page. */
export function selectedWidget(state: Pick<EditorState, "layout" | "pageId" | "selectedId">): Widget | undefined {
  if (!state.selectedId) return undefined;
  return currentPage(state)?.widgets.find((w) => w.id === state.selectedId);
}
