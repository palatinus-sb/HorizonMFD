import { useState, type DragEvent } from "react";
import type { Cell, Layout, Page, WidgetKind } from "../layout/types";
import { KINDS } from "../widgets/registry";
import { moveCell, sameCell, type GridPoint } from "./geometry";
import { groupFits, NEW_GROUP_SIZE } from "./ops";
import { draggedGroup, draggedKind } from "./Palette";

/** What is dropped from the palette: a widget kind, or a group. */
type Dropped = { kind: WidgetKind; cell: Cell } | { kind: "group"; cell: Cell };

interface Options {
  layout: Layout;
  page: Page;
  /** The grid cell under a point on the screen. */
  pointCell: (clientX: number, clientY: number) => GridPoint;
  onAdd: (kind: WidgetKind, at: { x: number; y: number }) => void;
  onAddGroup: (cell: Cell) => void;
}

/** Dropping things from the palette on the grid. */
export function useCanvasDrop({ layout, page, pointCell, onAdd, onAddGroup }: Options) {
  const [drop, setDrop] = useState<Dropped | null>(null);

  const dropCell = (e: DragEvent<HTMLDivElement>): Dropped | null => {
    const kind = draggedGroup(e.dataTransfer.types) ? "group" : draggedKind(e.dataTransfer.types);
    if (!kind) return null;
    const size = kind === "group" ? NEW_GROUP_SIZE : KINDS[kind].size;
    const cell = moveCell({ x: 0, y: 0, ...size }, { col: 0, row: 0 }, pointCell(e.clientX, e.clientY), layout.grid);
    return { kind, cell };
  };
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    const next = dropCell(e);
    if (!next) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setDrop((current) => (current && current.kind === next.kind && sameCell(current.cell, next.cell) ? current : next));
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    const next = dropCell(e);
    setDrop(null);
    if (!next) return;
    e.preventDefault();
    if (next.kind === "group") {
      if (groupFits(page, layout.grid, next.cell)) onAddGroup(next.cell);
      return;
    }
    // addWidget finds the nearest free spot (or a single cell) if this one is taken.
    onAdd(next.kind, { x: next.cell.x, y: next.cell.y });
  };

  return { drop, handlers: { onDragOver, onDragLeave, onDrop } };
}
