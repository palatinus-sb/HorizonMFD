import { useEffect, useState, type PointerEvent } from "react";
import { contains } from "../layout/groups";
import type { Cell, Group, Layout, Page } from "../layout/types";
import { HANDLES } from "./canvasParts";
import { moveCell, rectBetween, resizeCell, sameCell, type GridPoint, type Handle } from "./geometry";
import { groupFits, isFree, moveSelection, placeGroup, selectionBox } from "./ops";

const HANDLE_BY_KEY = new Map(HANDLES.map((h) => [h.key, h.handle]));

/**
 * Moving or resizing a widget or a group, moving a multi-selection (`start` and `cell`: the box
 * around it; `clicked`: what the pointer went down on, selected alone if it doesn't move), or
 * drawing a new group over empty cells.
 */
type Drag =
  | { kind: "widget" | "group"; pointerId: number; id: string; start: Cell; grab: GridPoint; handle?: Handle; cell: Cell }
  | { kind: "selection"; pointerId: number; start: Cell; grab: GridPoint; cell: Cell; clicked: { kind: "widget" | "group"; id: string } }
  | { kind: "draw"; pointerId: number; from: GridPoint; cell: Cell };

/** What a drag reports (EditorCanvas's props). */
interface DragActions {
  onSelect: (id: string | null) => void;
  onToggle: (id: string) => void;
  onSelectGroup: (id: string) => void;
  onToggleGroup: (id: string) => void;
  onMoveSelection: (dx: number, dy: number) => void;
  onPlace: (id: string, cell: Cell) => void;
  onPlaceGroup: (id: string, cell: Cell) => void;
  onAddGroup: (cell: Cell) => void;
}

interface Options extends DragActions {
  layout: Layout;
  page: Page;
  selectedWidgets: readonly string[];
  /** A multi-selection's groups. */
  multiGroups: readonly string[];
  /** The group selected alone. */
  selectedGroup: Group | undefined;
  /** The grid cell under a point on the screen. */
  pointCell: (clientX: number, clientY: number) => GridPoint;
}

/** Selecting, moving, resizing and drawing with the pointer (EditorCanvas says how it works for the user). */
export function useCanvasDrag({ layout, page, selectedWidgets, multiGroups, selectedGroup, pointCell, onSelect, onToggle, onSelectGroup, onToggleGroup, onMoveSelection, onPlace, onPlaceGroup, onAddGroup }: Options) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const multi = selectedWidgets.length + multiGroups.length > 1;
  /** Where a multi-selection moved by `cell - start` may go: the moved layout, or the same one. */
  const movedSelection = (start: Cell, cell: Cell) => moveSelection(layout, page.id, selectedWidgets, multiGroups, cell.x - start.x, cell.y - start.y);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as Element;
    const point = pointCell(e.clientX, e.clientY);
    const base = { pointerId: e.pointerId, grab: point };

    const groupHandle = target.closest<HTMLElement>("[data-group-handle]")?.dataset.groupHandle;
    if (groupHandle && selectedGroup) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ ...base, kind: "group", id: selectedGroup.id, start: selectedGroup.position, handle: HANDLE_BY_KEY.get(groupHandle), cell: selectedGroup.position });
      return;
    }

    const modifier = e.ctrlKey || e.metaKey || e.shiftKey;
    // A part of a multi-selection: moves all of it (a click without moving selects just that part).
    const moveAll = (clicked: { kind: "widget" | "group"; id: string }) => {
      const box = selectionBox(page, selectedWidgets, multiGroups);
      if (!box) return false;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ ...base, kind: "selection", start: box, cell: box, clicked });
      return true;
    };

    const id = target.closest<HTMLElement>("[data-widget-id]")?.dataset.widgetId;
    const widget = id ? page.widgets.find((w) => w.id === id) : undefined;
    if (widget) {
      if (modifier) {
        onToggle(widget.id);
        return;
      }
      if (multi && selectedWidgets.includes(widget.id) && moveAll({ kind: "widget", id: widget.id })) return;
      onSelect(widget.id);
      const handleKey = target.closest<HTMLElement>("[data-handle]")?.dataset.handle;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ ...base, kind: "widget", id: widget.id, start: widget.position, handle: handleKey ? HANDLE_BY_KEY.get(handleKey) : undefined, cell: widget.position });
      return;
    }

    // An empty cell: inside a group selects (and moves) the group, elsewhere draws a new one.
    const spot = { x: point.col, y: point.row, w: 1, h: 1 };
    const group = page.groups.find((g) => contains(g.position, spot));
    if (group && modifier) {
      onToggleGroup(group.id);
      return;
    }
    if (group && multi && multiGroups.includes(group.id) && moveAll({ kind: "group", id: group.id })) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (group) {
      onSelectGroup(group.id);
      setDrag({ ...base, kind: "group", id: group.id, start: group.position, cell: group.position });
    } else {
      setDrag({ kind: "draw", pointerId: e.pointerId, from: point, cell: spot });
    }
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const now = pointCell(e.clientX, e.clientY);
    let cell: Cell;
    if (drag.kind === "draw") cell = rectBetween(drag.from, now);
    else if (drag.kind === "selection") cell = moveCell(drag.start, drag.grab, now, layout.grid);
    else cell = drag.handle ? resizeCell(drag.start, drag.handle, now, layout.grid) : moveCell(drag.start, drag.grab, now, layout.grid);
    if (!sameCell(cell, drag.cell)) setDrag({ ...drag, cell });
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    setDrag(null);
    if (drag.kind === "draw") {
      // A click on an empty cell (no drag) only clears the selection.
      if (drag.cell.w === 1 && drag.cell.h === 1) onSelect(null);
      else if (groupFits(page, layout.grid, drag.cell)) onAddGroup(drag.cell);
      return;
    }
    if (drag.kind === "selection") {
      if (sameCell(drag.cell, drag.start)) {
        if (drag.clicked.kind === "widget") onSelect(drag.clicked.id);
        else onSelectGroup(drag.clicked.id);
      } else if (movedSelection(drag.start, drag.cell) !== layout) {
        onMoveSelection(drag.cell.x - drag.start.x, drag.cell.y - drag.start.y);
      }
      return;
    }
    if (sameCell(drag.cell, drag.start)) return;
    if (drag.kind === "widget") {
      if (isFree(page, layout.grid, drag.cell, drag.id)) onPlace(drag.id, drag.cell);
    } else if (placeGroup(layout, drag.id, drag.cell) !== layout) {
      onPlaceGroup(drag.id, drag.cell);
    }
  };
  const cancel = () => setDrag(null);

  // Escape drops a drag in progress.
  useEffect(() => {
    if (!drag) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setDrag(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [drag]);

  return { drag, movedSelection, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: cancel, onLostPointerCapture: cancel } };
}
