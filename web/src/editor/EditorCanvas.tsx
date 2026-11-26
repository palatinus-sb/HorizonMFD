import styled from "@emotion/styled";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent } from "react";
import { fitBox } from "../layout/fit";
import { contains, groupOf, isGroupDisabled } from "../layout/groups";
import { resolveWidget, type ResolvedWidget } from "../layout/states";
import type { Cell, Layout, Page, Widget, WidgetType } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { area, Box, CellOutline, cellStyle, GroupFrame, gridTemplate, Layer, useElementSize, WidgetCell } from "../viewer/gridParts";
import { rendererFor } from "../viewer/widgets/registry";
import { cellAt, moveCell, rectBetween, resizeCell, type GridPoint, type Handle } from "./geometry";
import { DEFAULT_SIZES, groupFits, isFree, placeGroup } from "./ops";
import { draggedType } from "./Palette";
import type { Selection, StatePreview } from "./store";

const Stage = styled.div`
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: #0b0e12;
  user-select: none;
  -webkit-user-select: none;
`;

const EditCell = styled(WidgetCell)`
  cursor: grab;
  touch-action: none;

  &[data-selected="true"] {
    z-index: 1;
    outline: 2px solid #58a6ff;
    outline-offset: 2px;
  }
  &[data-dragging="true"] {
    opacity: 0.35;
  }
`;

const EditGroup = styled(GroupFrame)`
  &[data-selected="true"] {
    outline: 2px solid #58a6ff;
    outline-offset: 1px;
  }
  &[data-dragging="true"] {
    opacity: 0.35;
  }
`;

/** Over the widgets, so a selected group's handles can be grabbed; only the handles take pointers. */
const GroupOutline = styled.div`
  position: relative;
  margin: -6px;
  pointer-events: none;
`;

const HandleDot = styled.span`
  position: absolute;
  z-index: 2;
  width: 10px;
  height: 10px;
  margin: -5px 0 0 -5px;
  border: 1px solid #0b0e12;
  border-radius: 2px;
  background: #58a6ff;
  touch-action: none;
  pointer-events: auto;
`;

const Ghost = styled.div`
  z-index: 3;
  border: 2px dashed #3dd68c;
  border-radius: 6px;
  background: rgba(61, 214, 140, 0.12);
  pointer-events: none;

  &[data-ok="false"] {
    border-color: #f85149;
    background: rgba(248, 81, 73, 0.14);
  }
  &[data-kind="group"] {
    margin: -6px;
    border-radius: 8px;
  }
`;

/** The eight resize handles: where on the widget (in %) and which edges each one moves. */
const HANDLES: Array<{ key: string; left: number; top: number; handle: Handle; cursor: string }> = [
  { key: "nw", left: 0, top: 0, handle: { dx: -1, dy: -1 }, cursor: "nwse-resize" },
  { key: "n", left: 50, top: 0, handle: { dx: 0, dy: -1 }, cursor: "ns-resize" },
  { key: "ne", left: 100, top: 0, handle: { dx: 1, dy: -1 }, cursor: "nesw-resize" },
  { key: "e", left: 100, top: 50, handle: { dx: 1, dy: 0 }, cursor: "ew-resize" },
  { key: "se", left: 100, top: 100, handle: { dx: 1, dy: 1 }, cursor: "nwse-resize" },
  { key: "s", left: 50, top: 100, handle: { dx: 0, dy: 1 }, cursor: "ns-resize" },
  { key: "sw", left: 0, top: 100, handle: { dx: -1, dy: 1 }, cursor: "nesw-resize" },
  { key: "w", left: 0, top: 50, handle: { dx: -1, dy: 0 }, cursor: "ew-resize" },
];
const HANDLE_BY_KEY = new Map(HANDLES.map((h) => [h.key, h.handle]));

/** Moving or resizing a widget or a group, or drawing a new group over empty cells. */
type Drag =
  | { kind: "widget" | "group"; pointerId: number; id: string; start: Cell; grab: GridPoint; handle?: Handle; cell: Cell }
  | { kind: "draw"; pointerId: number; from: GridPoint; cell: Cell };

const sameCell = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

interface CellProps {
  widget: Widget;
  resolved: ResolvedWidget;
  selected: boolean;
  handles: boolean;
  dragging: boolean;
}

const EditorWidget = memo(function EditorWidget({ widget, resolved, selected, handles, dragging }: CellProps) {
  const Renderer = rendererFor(widget.type);
  return (
    <EditCell
      data-widget-id={widget.id}
      data-widget-type={widget.type}
      data-type={widget.type}
      data-state={resolved.state}
      data-animation={resolved.animation}
      data-selected={selected}
      data-dragging={dragging || undefined}
      className={resolved.style.className}
      style={cellStyle(widget, resolved)}
      aria-label={`${widget.type} ${widget.text ?? widget.id}`}
      aria-selected={selected}
      role="option"
    >
      <Renderer widget={widget} resolved={resolved} pressed={false} />
      {handles &&
        HANDLES.map((h) => <HandleDot key={h.key} data-handle={h.key} style={{ left: `${h.left}%`, top: `${h.top}%`, cursor: h.cursor }} aria-hidden />)}
    </EditCell>
  );
});

interface Props {
  layout: Layout;
  page: Page;
  ctx: ValueContext;
  selection: Selection | null;
  /** A widget shown in a chosen state (the States tab's preview). */
  preview: StatePreview | null;
  /** Selects one widget, or nothing. */
  onSelect: (id: string | null) => void;
  /** Ctrl/Shift+click: adds a widget to the selection or takes it out. */
  onToggle: (id: string) => void;
  onSelectGroup: (id: string) => void;
  /** Moves or resizes a widget; only called with a free cell. */
  onPlace: (id: string, cell: Cell) => void;
  /** Moves (with its widgets) or resizes a group; only called when it fits. */
  onPlaceGroup: (id: string, cell: Cell) => void;
  /** A group drawn over empty cells; only called when it fits. */
  onAddGroup: (cell: Cell) => void;
  /** A palette item dropped on the grid, its top-left corner at `at`. */
  onAdd: (type: WidgetType, at: { x: number; y: number }) => void;
}

/**
 * One page on its grid, drawn like the viewer draws it and showing live values. Widgets: click to
 * select (Ctrl/Shift+click for several), drag to move, drag the handles to resize. Groups: click an
 * empty cell inside one to select it, drag to move it with its widgets, drag its handles to resize
 * it. Dragging over empty cells outside groups draws a new group. A dashed outline shows where
 * things will go, red where they can't.
 */
export function EditorCanvas({ layout, page, ctx, selection, preview, onSelect, onToggle, onSelectGroup, onPlace, onPlaceGroup, onAddGroup, onAdd }: Props) {
  const { ref, size } = useElementSize<HTMLDivElement>();
  const boxRef = useRef<HTMLDivElement>(null);
  const box = useMemo(() => fitBox(size, layout.target), [size, layout.target]);
  const { columns, rows, gap } = layout.grid;
  const gridStyle = useMemo(() => gridTemplate({ columns, rows, gap }), [columns, rows, gap]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [drop, setDrop] = useState<{ type: WidgetType; cell: Cell } | null>(null);

  const selectedWidgets = selection?.kind === "widgets" ? selection.ids : [];
  const selectedGroupId = selection?.kind === "group" ? selection.id : null;
  const selectedGroup = selectedGroupId ? page.groups.find((g) => g.id === selectedGroupId) : undefined;

  const groupStates = useMemo(() => new Map(page.groups.map((g) => [g.id, isGroupDisabled(g, ctx)])), [page.groups, ctx]);
  const resolved = useMemo(
    () =>
      page.widgets.map((w) => {
        const group = groupOf(w, page.groups);
        const forced = preview?.id === w.id ? preview.state : undefined;
        return { widget: w, resolved: resolveWidget(w, ctx, undefined, group ? groupStates.get(group.id) : false, forced) };
      }),
    [page.widgets, page.groups, ctx, groupStates, preview],
  );

  const pointCell = useCallback(
    (clientX: number, clientY: number): GridPoint => {
      const rect = boxRef.current?.getBoundingClientRect();
      if (!rect) return { col: 0, row: 0 };
      return cellAt({ x: clientX - rect.left, y: clientY - rect.top }, { width: rect.width, height: rect.height }, layout.grid);
    },
    [layout.grid],
  );

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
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

      const id = target.closest<HTMLElement>("[data-widget-id]")?.dataset.widgetId;
      const widget = id ? page.widgets.find((w) => w.id === id) : undefined;
      if (widget) {
        if (e.ctrlKey || e.metaKey || e.shiftKey) {
          onToggle(widget.id);
          return;
        }
        onSelect(widget.id);
        const handleKey = target.closest<HTMLElement>("[data-handle]")?.dataset.handle;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ ...base, kind: "widget", id: widget.id, start: widget.position, handle: handleKey ? HANDLE_BY_KEY.get(handleKey) : undefined, cell: widget.position });
        return;
      }

      // An empty cell: inside a group selects (and moves) the group, elsewhere draws a new one.
      const spot = { x: point.col, y: point.row, w: 1, h: 1 };
      const group = page.groups.find((g) => contains(g.position, spot));
      e.currentTarget.setPointerCapture(e.pointerId);
      if (group) {
        onSelectGroup(group.id);
        setDrag({ ...base, kind: "group", id: group.id, start: group.position, cell: group.position });
      } else {
        setDrag({ kind: "draw", pointerId: e.pointerId, from: point, cell: spot });
      }
    },
    [page.widgets, page.groups, selectedGroup, onSelect, onToggle, onSelectGroup, pointCell],
  );

  const onPointerMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      const now = pointCell(e.clientX, e.clientY);
      let cell: Cell;
      if (drag.kind === "draw") cell = rectBetween(drag.from, now);
      else cell = drag.handle ? resizeCell(drag.start, drag.handle, now, layout.grid) : moveCell(drag.start, drag.grab, now, layout.grid);
      if (!sameCell(cell, drag.cell)) setDrag({ ...drag, cell });
    },
    [drag, pointCell, layout.grid],
  );

  const onPointerUp = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      setDrag(null);
      if (drag.kind === "draw") {
        // A click on an empty cell (no drag) only clears the selection.
        if (drag.cell.w === 1 && drag.cell.h === 1) onSelect(null);
        else if (groupFits(page, layout.grid, drag.cell)) onAddGroup(drag.cell);
        return;
      }
      if (sameCell(drag.cell, drag.start)) return;
      if (drag.kind === "widget") {
        if (isFree(page, layout.grid, drag.cell, drag.id)) onPlace(drag.id, drag.cell);
      } else if (placeGroup(layout, drag.id, drag.cell) !== layout) {
        onPlaceGroup(drag.id, drag.cell);
      }
    },
    [drag, page, layout, onPlace, onPlaceGroup, onAddGroup, onSelect],
  );
  const cancel = useCallback(() => setDrag(null), []);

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

  const dropCell = useCallback(
    (e: DragEvent<HTMLDivElement>): { type: WidgetType; cell: Cell } | null => {
      const type = draggedType(e.dataTransfer.types);
      if (!type || !(type in DEFAULT_SIZES)) return null;
      const size = DEFAULT_SIZES[type];
      const cell = moveCell({ x: 0, y: 0, ...size }, { col: 0, row: 0 }, pointCell(e.clientX, e.clientY), layout.grid);
      return { type, cell };
    },
    [pointCell, layout.grid],
  );
  const onDragOver = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      const next = dropCell(e);
      if (!next) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setDrop((current) => (current && current.type === next.type && sameCell(current.cell, next.cell) ? current : next));
    },
    [dropCell],
  );
  const onDragLeave = useCallback((e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null);
  }, []);
  const onDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      const next = dropCell(e);
      setDrop(null);
      if (!next) return;
      e.preventDefault();
      // addWidget finds the nearest free spot (or a single cell) if this one is taken.
      onAdd(next.type, { x: next.cell.x, y: next.cell.y });
    },
    [dropCell, onAdd],
  );

  let ghost: { cell: Cell; ok: boolean; kind: "widget" | "group" } | null = null;
  if (drag?.kind === "draw") {
    if (drag.cell.w > 1 || drag.cell.h > 1) ghost = { cell: drag.cell, ok: groupFits(page, layout.grid, drag.cell), kind: "group" };
  } else if (drag && !sameCell(drag.cell, drag.start)) {
    const ok = drag.kind === "widget" ? isFree(page, layout.grid, drag.cell, drag.id) : placeGroup(layout, drag.id, drag.cell) !== layout;
    ghost = { cell: drag.cell, ok, kind: drag.kind };
  } else if (drop) {
    ghost = { cell: drop.cell, ok: isFree(page, layout.grid, drop.cell), kind: "widget" };
  }
  const movingId = ghost && drag && drag.kind !== "draw" ? drag.id : null;

  return (
    <Stage ref={ref} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      {size.width > 0 && (
        <Box
          ref={boxRef}
          style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
          data-page-id={page.id}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={cancel}
          onLostPointerCapture={cancel}
        >
          <Layer style={gridStyle} aria-hidden>
            {Array.from({ length: columns * rows }, (_, i) => (
              <CellOutline key={i} />
            ))}
          </Layer>
          <Layer style={gridStyle} aria-hidden>
            {page.groups.map((g) => (
              <EditGroup
                key={g.id}
                data-group-id={g.id}
                data-frame={g.frame}
                data-disabled={groupStates.get(g.id) ?? false}
                data-selected={g.id === selectedGroupId}
                data-dragging={movingId === g.id || undefined}
                className={g.className}
                style={{ ...area(g.position), background: g.style?.background, borderColor: g.style?.border }}
              >
                {g.title && <span>{g.title}</span>}
              </EditGroup>
            ))}
          </Layer>
          <Layer style={gridStyle} role="listbox" aria-label={`Widgets on ${page.name}`} aria-multiselectable>
            {resolved.map(({ widget, resolved: r }) => {
              const selected = selectedWidgets.includes(widget.id);
              return (
                <EditorWidget
                  key={widget.id}
                  widget={widget}
                  resolved={r}
                  selected={selected}
                  handles={selected && selectedWidgets.length === 1}
                  dragging={movingId === widget.id}
                />
              );
            })}
          </Layer>
          {selectedGroup && (
            <Layer style={{ ...gridStyle, pointerEvents: "none" }} aria-hidden>
              <GroupOutline style={area(selectedGroup.position)}>
                {HANDLES.map((h) => (
                  <HandleDot key={h.key} data-group-handle={h.key} style={{ left: `${h.left}%`, top: `${h.top}%`, cursor: h.cursor }} />
                ))}
              </GroupOutline>
            </Layer>
          )}
          {ghost && (
            <Layer style={{ ...gridStyle, pointerEvents: "none" }} aria-hidden>
              <Ghost data-ok={ghost.ok} data-kind={ghost.kind} style={area(ghost.cell)} />
            </Layer>
          )}
        </Box>
      )}
    </Stage>
  );
}
