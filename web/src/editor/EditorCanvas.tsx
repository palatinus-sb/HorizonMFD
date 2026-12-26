import { Dropdown } from "antd";
import { useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { isWidgetHidden } from "../layout/conditions";
import { fitBox } from "../layout/fit";
import { contains, groupOf, isGroupDisabled, widgetsInGroup } from "../layout/groups";
import type { ResolveOptions } from "../widgets/kind";
import { effectiveTheme } from "../layout/presets";
import { layoutFontVars } from "../layout/fonts";
import { themeVars } from "../layout/theme";
import type { Cell, Group, Layout, Page, Widget, WidgetKind } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { pageGutters } from "../layout/spacing";
import { WidgetBoundary } from "../viewer/BrokenWidget";
import { area, Box, CellOutline, cellAtIndex, frameStyle, groupFrameProps, gridTemplate, Layer, squareCells, useElementSize } from "../viewer/gridParts";
import { useCanvasMenu, type MenuTarget } from "./CanvasMenu";
import { EditGroup, EditorWidget, Ghost, GroupOutline, HandleDot, HANDLES, Stage } from "./canvasParts";
import { cellAt, sameCell, type GridPoint } from "./geometry";
import { MODE_COLORS, panelMode } from "./modes";
import { groupFits, isFree, placeGroup } from "./ops";
import type { Selection, StatePreview } from "./store";
import { useCanvasDrag } from "./useCanvasDrag";
import { useCanvasDrop } from "./useCanvasDrop";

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
  /** Moves a multi-selection by whole cells; only called when it can go there (ops, moveSelection). */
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

  const selectedWidgets = selection?.kind === "widgets" ? selection.ids : [];
  const selectedGroupId = selection?.kind === "group" ? selection.id : null;
  // A multi-selection's groups (a group selected alone is selectedGroupId).
  const multiGroups = selection?.kind === "widgets" ? (selection.groups ?? []) : [];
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

  const { drag, movedSelection, handlers: dragHandlers } = useCanvasDrag({
    layout, page, selectedWidgets, multiGroups, selectedGroup, pointCell, onSelect, onToggle, onSelectGroup, onToggleGroup, onMoveSelection, onPlace, onPlaceGroup, onAddGroup,
  });
  const { drop, handlers: dropHandlers } = useCanvasDrop({ layout, page, pointCell, onAdd, onAddGroup });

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
      {...dropHandlers}
    >
      {size.width > 0 && (
        <Dropdown menu={menu} trigger={["contextMenu"]}>
          <Box
            ref={boxRef}
            style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
            data-page-id={page.id}
            {...dragHandlers}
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
