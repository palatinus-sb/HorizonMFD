import { App, type MenuProps } from "antd";
import type { Cell, Layout, Page } from "../layout/types";
import {
  copySelection,
  cutSelection,
  deleteSelection,
  duplicateSelected,
  groupSelection,
  moveSelectionToPage,
  pasteClipHere,
  readClipboard,
  ungroupSelected,
  writeClipboard,
} from "./commands";
import { groupBoxFor } from "./ops";
import type { Selection } from "./store";

// The canvas's right-click menu: what the shortcuts and the side panel do, where the pointer is.

/** What was right-clicked: a widget, a group's empty space, or a cell outside groups. */
export type MenuTarget = { kind: "widget" | "group" | "cell"; cell: Cell };

interface Options {
  layout: Layout;
  page: Page;
  selection: Selection | null;
  target: MenuTarget | null;
  onAddGroup: (cell: Cell) => void;
}

const shortcut = (keys: string) => <kbd style={{ font: "inherit", opacity: 0.6 }}>{keys}</kbd>;

/** The menu for the right-clicked spot (the selection follows the click before it opens). */
export function useCanvasMenu({ layout, page, selection, target, onAddGroup }: Options): MenuProps {
  const { message } = App.useApp();
  const warn = (problem: string | null) => {
    if (problem) void message.warning(problem);
  };

  const ids = selection?.kind === "widgets" ? selection.ids : [];
  const groupIds = selection?.kind === "group" ? [selection.id] : selection?.kind === "widgets" ? (selection.groups ?? []) : [];
  const count = ids.length + groupIds.length;
  const groupAlone = selection?.kind === "group";
  const canGroup = ids.length > 0 && groupIds.length === 0 && groupBoxFor(page, layout.grid, ids) !== null;
  const otherPages = layout.pages.filter((p) => p.id !== page.id);
  const at = target ? { x: target.cell.x, y: target.cell.y } : undefined;

  const copy = () => {
    const clip = copySelection();
    if (clip) void writeClipboard(clip);
  };
  const cut = () => {
    const clip = cutSelection();
    if (clip) void writeClipboard(clip);
  };
  const paste = async () => warn(pasteClipHere(await readClipboard(), at));

  const pasteItem = { key: "paste", label: "Paste here", extra: shortcut("Ctrl+V") };
  const items: MenuProps["items"] =
    target?.kind === "cell" || count === 0
      ? [pasteItem, { type: "divider" }, { key: "add-group", label: "New group here" }]
      : [
          { key: "cut", label: "Cut", extra: shortcut("Ctrl+X") },
          { key: "copy", label: "Copy", extra: shortcut("Ctrl+C") },
          pasteItem,
          ...(ids.length === 1 && groupIds.length === 0 ? [{ key: "duplicate", label: "Duplicate", extra: shortcut("Ctrl+D") }] : []),
          { type: "divider" },
          {
            key: "move",
            label: "Move to page",
            disabled: otherPages.length === 0,
            children: otherPages.map((p) => ({ key: `move:${p.id}`, label: p.name })),
          },
          ...(canGroup ? [{ key: "group", label: "Group" }] : []),
          ...(groupIds.length > 0 ? [{ key: "ungroup", label: groupIds.length > 1 ? "Ungroup all" : "Ungroup" }] : []),
          { type: "divider" },
          ...(groupAlone ? [] : [{ key: "delete", label: count > 1 ? `Delete (${count})` : "Delete", danger: true, extra: shortcut("Del") }]),
        ];

  const onClick: MenuProps["onClick"] = ({ key }) => {
    if (key.startsWith("move:")) return warn(moveSelectionToPage(key.slice("move:".length)));
    switch (key) {
      case "cut":
        return cut();
      case "copy":
        return copy();
      case "paste":
        return void paste();
      case "duplicate":
        return warn(duplicateSelected());
      case "group":
        return warn(groupSelection());
      case "ungroup":
        return ungroupSelected();
      case "delete":
        return deleteSelection();
      case "add-group":
        if (target) onAddGroup({ ...target.cell, w: 1, h: 1 });
        return;
    }
  };

  return { items, onClick };
}
