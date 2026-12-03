import { PALETTE } from "../ui/theme";
import type { Selection } from "./store";

// What the side panel edits right now, and its accent color: the panel's header, its tabs and the
// canvas (outline, handles) share it, so it's always clear what a change goes to.

export type PanelMode = "layout" | "widget" | "group" | "selection";

export const MODE_COLORS: Record<PanelMode, string> = {
  layout: PALETTE.muted,
  widget: PALETTE.primary,
  group: "#b18cf2",
  selection: "#f0a35a",
};

/** The mode for a canvas selection: nothing is the layout, several things (widgets, groups) a selection. */
export function panelMode(selection: Selection | null): PanelMode {
  if (!selection) return "layout";
  if (selection.kind === "group") return "group";
  const count = selection.ids.length + (selection.groups?.length ?? 0);
  return count > 1 ? "selection" : selection.ids.length === 1 ? "widget" : selection.groups?.length === 1 ? "group" : "layout";
}
