import { widgetsInGroup } from "../layout/groups";
import { normalizeWidget } from "../layout/normalize";
import { LAYOUT_VERSION, type Cell, type Group, type Widget } from "../layout/types";
import { clipOf, deleteGroup, deleteWidgets, duplicateWidget, groupWidgets, moveToPage, pasteClip, type Clip, type Pasted } from "./ops";
import { currentPage, selectedGroup, selectedGroupIds, selectedIds, selectedWidget, useEditor } from "./store";

// What the editor does to the selection, for the keyboard shortcuts, the canvas's context menu and
// the side panel alike. Each works on the store's current state; those that can fail return what to
// tell the user (null when done).

/** The last copy in this tab: paste falls back to it when the system clipboard can't be read. */
let lastCopy: Clip | null = null;

/** The clipboard text that marks a copy of widgets. */
const CLIP_TAG = "starmfd";

/** What is selected on the current page, as ids. */
function selectionParts() {
  const state = useEditor.getState();
  const group = selectedGroup(state);
  return { state, page: currentPage(state), ids: selectedIds(state), groupIds: group ? [group.id] : selectedGroupIds(state) };
}

export function hasSelection(): boolean {
  const { ids, groupIds } = selectionParts();
  return ids.length + groupIds.length > 0;
}

/** Ctrl+D: a copy of the one selected widget next to it. */
export function duplicateSelected(): string | null {
  const state = useEditor.getState();
  const widget = selectedWidget(state);
  if (!widget || !state.layout) return null;
  const result = duplicateWidget(state.layout, widget.id);
  if (!result) return "No room next to it for a copy.";
  state.apply(() => result.layout);
  state.select(result.id);
  return null;
}

/** Del: deletes the selected widgets; groups are ungrouped (their widgets stay). */
export function deleteSelection(): void {
  const { state, ids, groupIds } = selectionParts();
  if (ids.length + groupIds.length === 0) return;
  state.apply((l) => groupIds.reduce(deleteGroup, deleteWidgets(l, ids)));
  state.select(null);
}

/** Ungroups the selected group: the frame goes, its widgets stay. */
export function ungroupSelected(): void {
  const { state, groupIds } = selectionParts();
  if (groupIds.length === 0) return;
  state.apply((l) => groupIds.reduce(deleteGroup, l));
  state.select(null);
}

/** Groups the selected widgets (not when groups are selected). */
export function groupSelection(): string | null {
  const { state, page, ids, groupIds } = selectionParts();
  if (!state.layout || !page || ids.length === 0 || groupIds.length > 0) return null;
  const result = groupWidgets(state.layout, page.id, ids);
  if (!result) return "A frame around them would overlap another group.";
  state.apply(() => result.layout);
  state.selectGroup(result.id);
  return null;
}

// ---------- The clipboard ----------

/** The clipboard text for a copy: JSON a paste (here, or in another tab or layout) reads back. */
export function serializeClip(clip: Clip): string {
  return JSON.stringify({ [CLIP_TAG]: "widgets", version: LAYOUT_VERSION, widgets: clip.widgets, groups: clip.groups });
}

const isCell = (c: unknown): c is Cell => {
  const p = c as Partial<Cell> | null;
  return !!p && [p.x, p.y, p.w, p.h].every((n) => typeof n === "number" && Number.isInteger(n)) && p.w! >= 1 && p.h! >= 1;
};

/** A copy read back from clipboard text, with its widgets brought up to date; null when it isn't one. */
export function parseClip(text: string): Clip | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const r = raw as { [CLIP_TAG]?: unknown; widgets?: unknown; groups?: unknown } | null;
  if (!r || typeof r !== "object" || r[CLIP_TAG] !== "widgets") return null;
  const warnings: string[] = [];
  const widgets = (Array.isArray(r.widgets) ? r.widgets : [])
    .map((w) => normalizeWidget(w, "Pasted", warnings))
    .filter((w): w is Widget => w !== null && isCell(w.position));
  const groups = (Array.isArray(r.groups) ? (r.groups as Partial<Group>[]) : [])
    .filter((g) => typeof g?.id === "string" && isCell(g.position))
    .map((g) => ({ ...g, frame: g.frame ?? "line" }) as Group);
  return widgets.length + groups.length > 0 ? { widgets, groups } : null;
}

/** The selection as a copy (remembered for paste), or null when nothing is selected. */
export function copySelection(): Clip | null {
  const { page, ids, groupIds } = selectionParts();
  if (!page || ids.length + groupIds.length === 0) return null;
  const clip = clipOf(page, ids, groupIds);
  if (clip.widgets.length + clip.groups.length === 0) return null;
  lastCopy = clip;
  return clip;
}

/** Copies, then deletes what was copied (a group goes with its widgets). */
export function cutSelection(): Clip | null {
  const clip = copySelection();
  if (!clip) return null;
  const { state } = selectionParts();
  const groupIds = clip.groups.map((g) => g.id);
  state.apply((l) => groupIds.reduce(deleteGroup, deleteWidgets(l, clip.widgets.map((w) => w.id))));
  state.select(null);
  return clip;
}

/** Selects what a paste or move put on the current page: its groups, and the widgets outside them. */
function selectPasted(result: Pasted, pageId: string) {
  const state = useEditor.getState();
  const page = result.layout.pages.find((p) => p.id === pageId);
  const groups = page?.groups.filter((g) => result.groupIds.includes(g.id)) ?? [];
  const members = new Set(groups.flatMap((g) => widgetsInGroup(g, page!.widgets).map((w) => w.id)));
  state.selectWidgets(
    result.widgetIds.filter((id) => !members.has(id)),
    result.groupIds,
  );
}

/** Puts a copy on the current page (at `at`, its top-left, when given) and selects it. */
export function pasteClipHere(clip: Clip | null, at?: { x: number; y: number }): string | null {
  const state = useEditor.getState();
  const page = currentPage(state);
  if (!clip) return "Nothing to paste: copy widgets first (Ctrl+C).";
  if (!state.layout || !page) return null;
  const result = pasteClip(state.layout, page.id, clip, at);
  if (!result) return "No room on this page for what was copied.";
  state.apply(() => result.layout);
  selectPasted(result, page.id);
  return null;
}

/** The copy a paste from clipboard text uses: that text's, or this tab's last copy when the text is empty. */
export function clipFromText(text: string): Clip | null {
  return parseClip(text) ?? (text.trim() === "" ? lastCopy : null);
}

/** Copies to the system clipboard too, where it can (another tab or layout can paste it). */
export async function writeClipboard(clip: Clip): Promise<void> {
  try {
    await navigator.clipboard?.writeText(serializeClip(clip));
  } catch {
    // This tab still has it (lastCopy).
  }
}

/** The copy on the system clipboard, else this tab's last copy (when it can't be read). */
export async function readClipboard(): Promise<Clip | null> {
  try {
    const text = await navigator.clipboard?.readText();
    if (text !== undefined) return parseClip(text) ?? lastCopy;
  } catch {
    // Not allowed: this tab's own copy.
  }
  return lastCopy;
}

/** Moves the selection to another page (cells kept where free), then shows that page with it selected. */
export function moveSelectionToPage(pageId: string): string | null {
  const { state, page, ids, groupIds } = selectionParts();
  if (!state.layout || !page || ids.length + groupIds.length === 0) return null;
  const result = moveToPage(state.layout, page.id, ids, groupIds, pageId);
  if (!result) return "No room on that page for them.";
  state.apply(() => result.layout);
  state.setPage(pageId);
  selectPasted(result, pageId);
  return null;
}
