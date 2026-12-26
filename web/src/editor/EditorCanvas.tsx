import styled from "@emotion/styled";
import { EyeInvisibleOutlined } from "@ant-design/icons";
import { Dropdown } from "antd";
import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent, type PointerEvent } from "react";
import { isWidgetHidden } from "../layout/conditions";
import { fitBox } from "../layout/fit";
import { contains, groupOf, isGroupDisabled, widgetsInGroup } from "../layout/groups";
import type { ResolveOptions } from "../widgets/kind";
import { kindOf, KINDS, resolveWidget, widgetName } from "../widgets/registry";
import { effectiveTheme } from "../layout/presets";
import { layoutFontVars } from "../layout/fonts";
import { themeVars } from "../layout/theme";
import type { Cell, Group, Layout, Page, Widget, WidgetKind } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { pageGutters } from "../layout/spacing";
import { WidgetBoundary } from "../viewer/BrokenWidget";
import { area, Box, CellOutline, cellAtIndex, cellStyle, frameStyle, GroupFrame, groupFrameProps, gridTemplate, Layer, squareCells, useElementSize, WidgetCell, type SquareCells } from "../viewer/gridParts";
import { useCanvasMenu, type MenuTarget } from "./CanvasMenu";
import { cellAt, moveCell, rectBetween, resizeCell, type GridPoint, type Handle } from "./geometry";
import { MODE_COLORS, panelMode } from "./modes";
import { groupFits, isFree, moveSelection, NEW_GROUP_SIZE, placeGroup, selectionBox } from "./ops";
import { draggedGroup, draggedKind } from "./Palette";
import type { Selection, StatePreview } from "./store";

const Stage = styled.div`
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--theme-background);
  user-select: none;
  -webkit-user-select: none;

  /* Nothing selected: the layout is what the side panel edits (modes.ts). */
  &[data-mode="layout"]::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 4;
    box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--mode-color) 45%, transparent);
    pointer-events: none;
  }
`;

const EditCell = styled(WidgetCell)`
  cursor: grab;
  touch-action: none;

  &[data-selected="true"] {
    z-index: 1;
    outline: 2px solid var(--mode-color, var(--ant-color-primary));
    outline-offset: 2px;
  }
  /* Not what the side panel edits (a widget or a group is selected): stepped back a little. */
  &[data-dim="true"] {
    opacity: 0.55;
  }
  &[data-dim="true"][data-inert="true"] {
    opacity: 0.2;
  }
  &[data-dragging="true"] {
    opacity: 0.35;
  }
  /* Hidden in the viewer right now (hiddenWhen): only its contents fade, not the badge or the handles. */
  &[data-hidden="true"] > :not([data-hidden-badge], [data-handle]) {
    opacity: 0.25;
  }
`;

/** On a widget the viewer hides right now. */
const HiddenBadge = styled.span`
  position: absolute;
  z-index: 1;
  top: 4px;
  right: 4px;
  display: flex;
  padding: 3px;
  border: 1px solid var(--ant-color-border);
  border-radius: var(--ant-border-radius-sm);
  background: var(--ant-color-bg-container);
  color: var(--ant-color-warning);
  font-size: 12px;
`;

const EditGroup = styled(GroupFrame)`
  &[data-selected="true"] {
    outline: 2px solid var(--mode-color, var(--ant-color-primary));
    outline-offset: 1px;
  }
  &[data-dragging="true"] {
    opacity: 0.35;
  }
`;

/**
 * Over the widgets, so a selected group's handles can be grabbed; only the handles take pointers.
 * Placed like the frame (frameStyle), so the handles sit on its corners and edges.
 */
const GroupOutline = styled.div`
  position: relative;
  pointer-events: none;
`;

const HandleDot = styled.span`
  position: absolute;
  z-index: 2;
  width: 10px;
  height: 10px;
  margin: -5px 0 0 -5px;
  border: 1px solid var(--ant-color-bg-layout);
  border-radius: 2px;
  background: var(--mode-color, var(--ant-color-primary));
  touch-action: none;
  pointer-events: auto;
`;

const Ghost = styled.div`
  z-index: 3;
  border: 2px dashed var(--ant-color-success);
  border-radius: 6px;
  background: rgba(61, 214, 140, 0.12);
  pointer-events: none;

  &[data-ok="false"] {
    border-color: var(--ant-color-error);
    background: rgba(248, 81, 73, 0.14);
  }
  &[data-kind="group"] {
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

/**
 * Moving or resizing a widget or a group, moving a multi-selection (`start` and `cell`: the box
 * around it; `clicked`: what the pointer went down on, selected alone if it doesn't move), or
 * drawing a new group over empty cells.
 */
type Drag =
  | { kind: "widget" | "group"; pointerId: number; id: string; start: Cell; grab: GridPoint; handle?: Handle; cell: Cell }
  | { kind: "selection"; pointerId: number; start: Cell; grab: GridPoint; cell: Cell; clicked: { kind: "widget" | "group"; id: string } }
  | { kind: "draw"; pointerId: number; from: GridPoint; cell: Cell };

/** What is dropped from the palette: a widget kind, or a group. */
type Dropped = { kind: WidgetKind; cell: Cell } | { kind: "group"; cell: Cell };

const sameCell = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

interface CellProps {
  widget: Widget;
  ctx: ValueContext;
  options: ResolveOptions;
  selected: boolean;
  /** Not part of what is being edited: dimmed. */
  dim: boolean;
  handles: boolean;
  dragging: boolean;
  /** The viewer hides it right now (hiddenWhen). */
  hidden: boolean;
  square: SquareCells | null;
}

/** Works out the widget itself, so an error in that stays inside its boundary too. */
function EditorWidget({ widget, ctx, options, selected, dim, handles, dragging, hidden, square }: CellProps) {
  const resolved = resolveWidget(widget, ctx, options);
  const Renderer = kindOf(widget).Renderer;
  return (
    <EditCell
      data-widget-id={widget.id}
      data-widget-kind={widget.kind}
      data-kind={widget.kind}
      data-state={resolved.state}
      data-inert={resolved.inert || undefined}
      data-animation={resolved.animation}
      data-selected={selected}
      data-dim={dim || undefined}
      data-dragging={dragging || undefined}
      data-hidden={hidden || undefined}
      style={cellStyle(widget, resolved, square)}
      aria-label={`${kindOf(widget).label} ${widgetName(widget)}${hidden ? " (hidden now)" : ""}`}
      aria-selected={selected}
      role="option"
    >
      <Renderer widget={widget} resolved={resolved} pressed={false} />
      {hidden && (
        <HiddenBadge data-hidden-badge title="Hidden now in the viewer">
          <EyeInvisibleOutlined />
        </HiddenBadge>
      )}
      {handles &&
        HANDLES.map((h) => <HandleDot key={h.key} data-handle={h.key} style={{ left: `${h.left}%`, top: `${h.top}%`, cursor: h.cursor }} aria-hidden />)}
    </EditCell>
  );
}

interface Props {
  layout: Layout;
  page: Page;
  ctx: ValueContext;
  selection: Selection | null;
  /** A widget shown in a chosen state (the side panel's state preview, StateStrip). */
  preview: StatePreview | null;
  /** Selects one widget, or nothing. */
  onSelect: (id: string | null) => void;
  /** Ctrl/Shift+click: adds a widget to the selection or takes it out. */
  onToggle: (id: string) => void;
  onSelectGroup: (id: string) => void;
  /** Ctrl/Shift+click on a group's empty space: adds it to the selection or takes it out. */
  onToggleGroup: (id: string) => void;
  /** Moves a multi-selection by whole cells; only called when it can go there (ops.ts, moveSelection). */
  onMoveSelection: (dx: number, dy: number) => void;
  /** Moves or resizes a widget; only called with a free cell. */
  onPlace: (id: string, cell: Cell) => void;
  /** Moves (with its widgets) or resizes a group; only called when it fits. */
  onPlaceGroup: (id: string, cell: Cell) => void;
  /** A group drawn over empty cells; only called when it fits. */
  onAddGroup: (cell: Cell) => void;
  /** A palette item dropped on the grid, its top-left corner at `at`. */
  onAdd: (kind: WidgetKind, at: { x: number; y: number }) => void;
}

/**
 * One page on its grid, drawn like the viewer draws it and showing live values. Widgets: click to
 * select (Ctrl/Shift+click for several), drag to move, drag the handles to resize. Groups: click an
 * empty cell inside one to select it (Ctrl/Shift+click adds it to a multi-selection), drag to move
 * it with its widgets, drag its handles to resize it. Dragging any part of a multi-selection moves
 * all of it. Dragging over empty cells outside groups draws a new group. A dashed outline shows
 * where things will go, red where they can't.
 */
export function EditorCanvas({ layout, page, ctx, selection, preview, onSelect, onToggle, onSelectGroup, onToggleGroup, onMoveSelection, onPlace, onPlaceGroup, onAddGroup, onAdd }: Props) {
  const { ref, size } = useElementSize<HTMLDivElement>();
  const boxRef = useRef<HTMLDivElement>(null);
  const box = fitBox(size, layout.target);
  const { columns, rows } = layout.grid;
  const gutters = pageGutters(layout.grid, page.groups);
  const gridStyle = gridTemplate(gutters);
  const square = squareCells(box, gutters, layout.squareCells);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [drop, setDrop] = useState<Dropped | null>(null);

  const selectedWidgets = selection?.kind === "widgets" ? selection.ids : [];
  const selectedGroupId = selection?.kind === "group" ? selection.id : null;
  // A multi-selection's groups (a group selected alone is selectedGroupId).
  const multiGroups = selection?.kind === "widgets" ? (selection.groups ?? []) : [];
  const multi = selectedWidgets.length + multiGroups.length > 1;
  /** Where a multi-selection moved by `cell - start` may go: the moved layout, or the same one. */
  const movedSelection = (start: Cell, cell: Cell) => moveSelection(layout, page.id, selectedWidgets, multiGroups, cell.x - start.x, cell.y - start.y);
  const selectedGroup = selectedGroupId ? page.groups.find((g) => g.id === selectedGroupId) : undefined;
  const mode = panelMode(selection);
  // A group's widgets stay bright with it.
  const members = new Set(selectedGroup ? widgetsInGroup(selectedGroup, page.widgets).map((w) => w.id) : []);
  const dimmed = (id: string) => (mode === "widget" ? !selectedWidgets.includes(id) : mode === "group" ? !members.has(id) : false);

  const groupStates = new Map(page.groups.map((g) => [g.id, isGroupDisabled(g, ctx)]));
  const optionsOf = (w: Widget): ResolveOptions => {
    const group = groupOf(w, page.groups);
    return { groupDisabled: group ? groupStates.get(group.id) : false, forced: preview?.id === w.id ? preview.state : undefined };
  };

  const pointCell = (clientX: number, clientY: number): GridPoint => {
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect) return { col: 0, row: 0 };
    return cellAt({ x: clientX - rect.left, y: clientY - rect.top }, { width: rect.width, height: rect.height }, gutters);
  };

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

  // Right-click: the menu for what is under the pointer, selected first (as a click would) unless
  // it's already part of the selection.
  const [menuTarget, setMenuTarget] = useState<MenuTarget | null>(null);
  const onContextMenu = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    const point = pointCell(e.clientX, e.clientY);
    const cell = { x: point.col, y: point.row, w: 1, h: 1 };
    const id = target.closest<HTMLElement>("[data-widget-id]")?.dataset.widgetId;
    const widget = id ? page.widgets.find((w) => w.id === id) : undefined;
    if (widget) {
      if (!selectedWidgets.includes(widget.id)) onSelect(widget.id);
      setMenuTarget({ kind: "widget", cell });
      return;
    }
    const group = page.groups.find((g) => contains(g.position, cell));
    if (group) {
      if (selectedGroupId !== group.id && !multiGroups.includes(group.id)) onSelectGroup(group.id);
      setMenuTarget({ kind: "group", cell });
      return;
    }
    onSelect(null);
    setMenuTarget({ kind: "cell", cell });
  };
  const menu = useCanvasMenu({ layout, page, selection, target: menuTarget, onAddGroup });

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

  const dropCell = (e: DragEvent<HTMLDivElement>): Dropped | null => {
    const kind = draggedGroup(e.dataTransfer.types) ? "group" : draggedKind(e.dataTransfer.types);
    if (!kind) return null;
    const size = kind === "group" ? NEW_GROUP_SIZE : KINDS[kind].size;
    const cell = moveCell({ x: 0, y: 0, ...size }, { col: 0, row: 0 }, pointCell(e.clientX, e.clientY), layout.grid);
    return { kind, cell } as Dropped;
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

  // Where things will go: one outline each (several for a multi-selection), and what they'd look like.
  type GhostItem = { key: string; cell: Cell; kind: "widget" | "group"; group?: Group };
  let ghosts: GhostItem[] = [];
  let ghostOk = true;
  const moving = new Set<string>();
  if (drag?.kind === "draw") {
    if (drag.cell.w > 1 || drag.cell.h > 1) {
      ghosts = [{ key: "draw", cell: drag.cell, kind: "group" }];
      ghostOk = groupFits(page, layout.grid, drag.cell);
    }
  } else if (drag?.kind === "selection") {
    if (!sameCell(drag.cell, drag.start)) {
      const dx = drag.cell.x - drag.start.x;
      const dy = drag.cell.y - drag.start.y;
      const groups = page.groups.filter((g) => multiGroups.includes(g.id));
      const widgets = new Set(selectedWidgets);
      for (const g of groups) for (const w of widgetsInGroup(g, page.widgets)) widgets.add(w.id);
      const shift = (c: Cell) => ({ ...c, x: c.x + dx, y: c.y + dy });
      ghosts = [
        ...groups.map((g) => ({ key: `g:${g.id}`, cell: shift(g.position), kind: "group" as const, group: g })),
        ...page.widgets.filter((w) => widgets.has(w.id)).map((w) => ({ key: `w:${w.id}`, cell: shift(w.position), kind: "widget" as const })),
      ];
      ghostOk = movedSelection(drag.start, drag.cell) !== layout;
      for (const g of groups) moving.add(g.id);
      for (const id of widgets) moving.add(id);
    }
  } else if (drag && !sameCell(drag.cell, drag.start)) {
    ghostOk = drag.kind === "widget" ? isFree(page, layout.grid, drag.cell, drag.id) : placeGroup(layout, drag.id, drag.cell) !== layout;
    const group = drag.kind === "group" ? page.groups.find((g) => g.id === drag.id) : undefined;
    ghosts = [{ key: "drag", cell: drag.cell, kind: drag.kind, group }];
    moving.add(drag.id);
  } else if (drop) {
    ghosts = [{ key: "drop", cell: drop.cell, kind: drop.kind === "group" ? "group" : "widget" }];
    ghostOk = drop.kind === "group" ? groupFits(page, layout.grid, drop.cell) : isFree(page, layout.grid, drop.cell);
  }
  // A group's ghost is drawn like its frame would be there; a new group's like a default (line) one.
  const ghostStyle = (g: GhostItem) => (g.kind === "group" ? frameStyle({ frame: "line", ...g.group, position: g.cell }) : area(g.cell));

  return (
    // The layout theme as CSS variables, for the grid parts (gridParts.tsx), as in the viewer.
    <Stage
      ref={ref}
      data-mode={mode}
      style={{ ...themeVars(effectiveTheme(layout, ctx)), ...layoutFontVars(layout.font), "--mode-color": MODE_COLORS[mode] } as CSSProperties}
      onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      {size.width > 0 && (
        <Dropdown menu={menu} trigger={["contextMenu"]}>
          <Box
            ref={boxRef}
            style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
            data-page-id={page.id}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
            onContextMenuCapture={onContextMenu}
          >
            <Layer style={gridStyle} aria-hidden>
              {Array.from({ length: columns * rows }, (_, i) => (
                <CellOutline key={i} style={area(cellAtIndex(i, columns))} />
              ))}
            </Layer>
            <Layer style={gridStyle} aria-hidden>
              {page.groups.map((g) => (
                <EditGroup
                  key={g.id}
                  {...groupFrameProps(g)}
                  data-disabled={groupStates.get(g.id) ?? false}
                  data-selected={g.id === selectedGroupId || multiGroups.includes(g.id)}
                  data-dragging={moving.has(g.id) || undefined}
                >
                  {g.title && <span>{g.title}</span>}
                </EditGroup>
              ))}
            </Layer>
            <Layer style={gridStyle} role="listbox" aria-label={`Widgets on ${page.name}`} aria-multiselectable>
              {page.widgets.map((widget) => {
                const selected = selectedWidgets.includes(widget.id);
                return (
                  <WidgetBoundary key={widget.id} widget={widget}>
                    <EditorWidget
                      widget={widget}
                      ctx={ctx}
                      options={optionsOf(widget)}
                      selected={selected}
                      dim={dimmed(widget.id)}
                      handles={selected && selectedWidgets.length === 1}
                      dragging={moving.has(widget.id)}
                      hidden={isWidgetHidden(widget, ctx)}
                      square={square}
                    />
                  </WidgetBoundary>
                );
              })}
            </Layer>
            {selectedGroup && (
              <Layer style={{ ...gridStyle, pointerEvents: "none" }} aria-hidden>
                <GroupOutline style={frameStyle(selectedGroup)}>
                  {HANDLES.map((h) => (
                    <HandleDot key={h.key} data-group-handle={h.key} style={{ left: `${h.left}%`, top: `${h.top}%`, cursor: h.cursor }} />
                  ))}
                </GroupOutline>
              </Layer>
            )}
            {ghosts.length > 0 && (
              <Layer style={{ ...gridStyle, pointerEvents: "none" }} aria-hidden>
                {ghosts.map((g) => (
                  <Ghost key={g.key} data-ok={ghostOk} data-kind={g.kind} style={ghostStyle(g)} />
                ))}
              </Layer>
            )}
          </Box>
        </Dropdown>
      )}
    </Stage>
  );
}
