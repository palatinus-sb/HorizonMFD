import { temporal } from "zundo";
import { create, useStore } from "zustand";
import type { Group, Layout, Page, Widget, WidgetState } from "../layout/types";
import { findGroup, findWidget } from "./ops";

/** Changes to the same field this close together are one undo step (typing a name). */
const COALESCE_MS = 1000;
const HISTORY_LIMIT = 100;

/**
 * What is selected on the canvas: one group alone, or widgets (and with several things, groups too:
 * a multi-selection, moved together). Build one with selectionOf.
 */
export type Selection = { kind: "widgets"; ids: string[]; groups?: string[] } | { kind: "group"; id: string };

/** A widget shown in a chosen state on the canvas, whatever its conditions say (the States tab). */
export interface StatePreview {
  id: string;
  state: WidgetState;
}

interface EditorState {
  /** The layout being edited; null until loaded. */
  layout: Layout | null;
  /** The version on the PC this edit started from (ETag), for the conflict check when saving. */
  baseEtag: string | null;
  /** The layout as last loaded or saved, to tell whether there are unsaved changes. */
  saved: Layout | null;
  pageId: string;
  selection: Selection | null;
  preview: StatePreview | null;

  /** Starts editing a layout as loaded from the PC: no unsaved changes, no undo history. */
  load: (layout: Layout, etag: string | null) => void;
  /**
   * Applies an edit (one of ops). An edit that returns the same layout changes nothing. Edits
   * with the same `coalesce` key in a quick run (typing into a field) are one undo step.
   */
  apply: (edit: (layout: Layout) => Layout, coalesce?: string) => void;
  markSaved: (layout: Layout, etag: string | null) => void;
  setPage: (pageId: string) => void;
  /** Selects one widget, or nothing. */
  select: (widgetId: string | null) => void;
  /** Adds a widget to the selection or takes it out (Ctrl/Shift+click). */
  toggleSelect: (widgetId: string) => void;
  /** Selects these widgets, and these groups with them. */
  selectWidgets: (widgetIds: string[], groupIds?: string[]) => void;
  selectGroup: (groupId: string) => void;
  /** Adds a group to the selection or takes it out (Ctrl/Shift+click on its empty space). */
  toggleGroup: (groupId: string) => void;
  setPreview: (preview: StatePreview | null) => void;
}

let lastCoalesce: { key: string; at: number } | null = null;

/** The selection of these widgets and groups: nothing is null, one group alone is that group. */
export function selectionOf(ids: string[], groups: string[] = []): Selection | null {
  if (ids.length === 0 && groups.length === 0) return null;
  if (ids.length === 0 && groups.length === 1) return { kind: "group", id: groups[0] };
  return groups.length > 0 ? { kind: "widgets", ids, groups } : { kind: "widgets", ids };
}

/** The widgets and groups of a selection. */
function partsOf(selection: Selection | null): { ids: string[]; groups: string[] } {
  if (!selection) return { ids: [], groups: [] };
  return selection.kind === "group" ? { ids: [], groups: [selection.id] } : { ids: selection.ids, groups: selection.groups ?? [] };
}

const without = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

/** The part of a selection that still exists in `layout`. */
function keepExisting(selection: Selection | null, layout: Layout): Selection | null {
  if (!selection) return null;
  const { ids, groups } = partsOf(selection);
  const keptIds = ids.filter((id) => findWidget(layout, id));
  const keptGroups = groups.filter((id) => findGroup(layout, id));
  return keptIds.length === ids.length && keptGroups.length === groups.length ? selection : selectionOf(keptIds, keptGroups);
}

export const useEditor = create<EditorState>()(
  temporal(
    (set, get) => ({
      layout: null,
      baseEtag: null,
      saved: null,
      pageId: "",
      selection: null,
      preview: null,

      load: (layout, etag) => {
        const history = useEditor.temporal.getState();
        history.pause();
        const { pageId, selection } = get();
        set({
          layout,
          saved: layout,
          baseEtag: etag,
          // Keep the page and selection over a reload, where they still exist.
          pageId: layout.pages.some((p) => p.id === pageId) ? pageId : (layout.pages[0]?.id ?? ""),
          selection: keepExisting(selection, layout),
          preview: null,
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
      setPage: (pageId) => set({ pageId, selection: null, preview: null }),
      select: (widgetId) => set({ selection: widgetId ? selectionOf([widgetId]) : null, preview: null }),
      toggleSelect: (widgetId) => {
        const { ids, groups } = partsOf(get().selection);
        set({ selection: selectionOf(without(ids, widgetId), groups), preview: null });
      },
      selectWidgets: (widgetIds, groupIds = []) => set({ selection: selectionOf(widgetIds, groupIds), preview: null }),
      selectGroup: (groupId) => set({ selection: { kind: "group", id: groupId }, preview: null }),
      toggleGroup: (groupId) => {
        const { ids, groups } = partsOf(get().selection);
        set({ selection: selectionOf(ids, without(groups, groupId)), preview: null });
      },
      setPreview: (preview) => set({ preview }),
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

/** Each layout's JSON, made once: layouts are never changed in place, an edit makes a new one. */
const jsonByLayout = new WeakMap<Layout, string>();

function jsonOf(layout: Layout | null): string | null {
  if (!layout) return null;
  let json = jsonByLayout.get(layout);
  if (json === undefined) {
    json = JSON.stringify(layout);
    jsonByLayout.set(layout, json);
  }
  return json;
}

/** Whether the layout differs from the one on the PC (as last loaded or saved). Runs on every change in the store. */
export function isDirty(state: Pick<EditorState, "layout" | "saved">): boolean {
  if (state.layout === state.saved) return false;
  return jsonOf(state.layout) !== jsonOf(state.saved);
}

/** The page shown: the chosen one, or the first when it is gone (undo of an added page). */
export function currentPage(state: Pick<EditorState, "layout" | "pageId">): Page | undefined {
  return state.layout?.pages.find((p) => p.id === state.pageId) ?? state.layout?.pages[0];
}

type SelectionState = Pick<EditorState, "layout" | "pageId" | "selection">;

/** The selected widget, when exactly one is selected and it is on the current page. */
export function selectedWidget(state: SelectionState): Widget | undefined {
  const s = state.selection;
  if (s?.kind !== "widgets" || s.ids.length !== 1 || (s.groups?.length ?? 0) > 0) return undefined;
  return currentPage(state)?.widgets.find((w) => w.id === s.ids[0]);
}

const NONE: readonly string[] = [];

/** The ids of the selected widgets (empty when a group or nothing is selected). Stable while unchanged. */
export function selectedIds(state: Pick<EditorState, "selection">): readonly string[] {
  return state.selection?.kind === "widgets" ? state.selection.ids : NONE;
}

/** The groups in a multi-selection (empty for a group selected alone, or none). Stable while unchanged. */
export function selectedGroupIds(state: Pick<EditorState, "selection">): readonly string[] {
  return state.selection?.kind === "widgets" ? (state.selection.groups ?? NONE) : NONE;
}

/** The selected group, if it is on the current page. */
export function selectedGroup(state: SelectionState): Group | undefined {
  const s = state.selection;
  if (s?.kind !== "group") return undefined;
  return currentPage(state)?.groups.find((g) => g.id === s.id);
}
