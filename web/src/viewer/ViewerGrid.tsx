import styled from "@emotion/styled";
import { useRef, type MouseEvent, type PointerEvent } from "react";
import type { InputDispatcher } from "../hub/InputDispatcher";
import { confirmMs } from "../layout/gameAction";
import { isWidgetHidden } from "../layout/conditions";
import { fitBox, rotateDelta } from "../layout/fit";
import { isGroupDisabled, isWidgetDimmed } from "../layout/groups";
import type { PendingPress } from "../widgets/kind";
import { actionOf, isControl, kindOf, resolveWidget } from "../widgets/registry";
import type { Group, Layout, Page, Widget } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { pageGutters } from "../layout/spacing";
import { WidgetBoundary } from "./BrokenWidget";
import { ConfirmHold, ConfirmTap } from "./confirm";
import { area, Box, CellOutline, cellAtIndex, cellStyle, GroupFrame, groupFrameProps, gridTemplate, Layer, squareCells, useElementSize, WidgetCell, type SquareCells } from "./gridParts";
import { usePress } from "./usePress";

const Stage = styled.div<{ rotated: boolean }>`
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  /* The browser may pan across the page swipe, never along it (that's ours). */
  touch-action: ${(p) => (p.rotated ? "pan-x" : "pan-y")};
  user-select: none;
  -webkit-user-select: none;
  /* No long-press callout on iOS: holding a button must keep it held. */
  -webkit-touch-callout: none;
`;

export type RejectedTone = "error" | "warning";

/** A button that was tapped once and sends its action on a second tap until `until` (epoch ms). */
export interface ArmedButton {
  widgetId: string;
  part: number;
  until: number;
}

/** No context menu (right-click, or a long press on Android): it would cut off a held button. */
const noMenu = (e: MouseEvent) => e.preventDefault();

interface WidgetViewProps {
  widget: Widget;
  ctx: ValueContext;
  pending: PendingPress | undefined;
  dimmed: boolean;
  /** Its last press didn't reach the game: an error, or only a warning (the game isn't focused). */
  rejected: RejectedTone | null;
  square: SquareCells | null;
  armed: ArmedButton[];
  dispatcher: InputDispatcher;
  onPress: (widget: Widget, part: number) => void;
}

function WidgetView({ widget, ctx, pending, dimmed, rejected, square, armed, dispatcher, onPress }: WidgetViewProps) {
  const interactive = isControl(widget);
  const { pressed, part, handlers } = usePress(widget, dimmed || !interactive, dispatcher, onPress);
  const resolved = resolveWidget(widget, ctx, { pending, dimmed, pressed, part });
  const { Renderer, pressFeedback = true } = kindOf(widget);
  const action = pressed ? actionOf(widget, part) : undefined;
  const holding = action?.kind === "scAction" && action.confirm?.mode === "hold" ? action.confirm : undefined;
  return (
    <WidgetCell
      data-widget-id={widget.id}
      data-widget-kind={widget.kind}
      data-kind={widget.kind}
      data-state={resolved.state}
      data-inert={resolved.inert || undefined}
      data-pressed={pressed && pressFeedback}
      data-rejected={rejected !== null || undefined}
      data-rejected-tone={rejected ?? undefined}
      data-animation={resolved.animation}
      data-interactive={interactive}
      style={cellStyle(widget, resolved, square)}
      role={interactive ? "button" : undefined}
      aria-disabled={interactive ? resolved.inert : undefined}
      {...(interactive ? handlers : {})}
    >
      <Renderer widget={widget} resolved={resolved} pressed={pressed} live={!dimmed} />
      {holding && <ConfirmHold widget={widget} part={part} ms={confirmMs(holding)} />}
      {armed.map((a) => (a.widgetId === widget.id ? <ConfirmTap key={a.part} widget={widget} part={a.part} /> : null))}
    </WidgetCell>
  );
}

interface Props {
  layout: Layout;
  page: Page;
  ctx: ValueContext;
  pending: Record<string, PendingPress>;
  /** The widget whose last press didn't reach the game, flashed briefly. */
  rejectedId?: string | null;
  /** How that widget shows it: "warning" when the game only isn't focused. */
  rejectedTone?: RejectedTone;
  /** The buttons waiting for their second tap. */
  armed?: ArmedButton[];
  dispatcher: InputDispatcher;
  onPress: (widget: Widget, part: number) => void;
  /** Swipes on the empty parts of the page (not on a button). */
  onSwipe: (direction: 1 | -1) => void;
  /** The viewer is turned a quarter turn (fit.ts, needsRotation): swipes run down the screen. */
  rotated?: boolean;
}

const SWIPE_MIN_PX = 60;

/**
 * One page of a layout on its grid, scaled into the space available (fit.ts): it fills it, or
 * keeps the aspect ratio of the screen the layout was made for. Groups are drawn under the widgets.
 */
export function ViewerGrid({ layout, page, ctx, pending, rejectedId = null, rejectedTone = "error", armed = [], dispatcher, onPress, onSwipe, rotated = false }: Props) {
  const { ref, size } = useElementSize<HTMLDivElement>();
  const box = fitBox(size, layout.target);
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);
  const { columns, rows } = layout.grid;

  const gutters = pageGutters(layout.grid, page.groups);
  const gridStyle = gridTemplate(gutters);
  const square = squareCells(box, gutters, layout.squareCells);

  const groupStates = new Map(page.groups.map((g) => [g.id, isGroupDisabled(g, ctx)]));

  // A hidden widget isn't rendered at all: one held while it hides lets go of its key (usePress).
  const shown = page.widgets.filter((w) => !isWidgetHidden(w, ctx));

  const onPointerDown = (e: PointerEvent) => {
    if ((e.target as Element).closest('[data-interactive="true"]')) return;
    swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onPointerUp = (e: PointerEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || start.id !== e.pointerId) return;
    const moved = { dx: e.clientX - start.x, dy: e.clientY - start.y };
    const { dx, dy } = rotated ? rotateDelta(moved.dx, moved.dy) : moved;
    if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > 2 * Math.abs(dy)) onSwipe(dx < 0 ? 1 : -1);
  };
  const onPointerCancel = () => {
    swipe.current = null;
  };

  return (
    <Stage ref={ref} rotated={rotated} onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onContextMenu={noMenu}>
      {size.width > 0 && (
        <Box style={{ left: box.left, top: box.top, width: box.width, height: box.height }} data-page-id={page.id}>
          {page.widgets.length === 0 && (
            <Layer style={gridStyle} aria-hidden>
              {Array.from({ length: columns * rows }, (_, i) => (
                <CellOutline key={i} style={area(cellAtIndex(i, columns))} />
              ))}
            </Layer>
          )}
          <Layer style={gridStyle} aria-hidden>
            {page.groups.map((g: Group) => (
              <GroupFrame key={g.id} {...groupFrameProps(g)} data-disabled={groupStates.get(g.id) ?? false}>
                {g.title && <span>{g.title}</span>}
              </GroupFrame>
            ))}
          </Layer>
          <Layer style={gridStyle}>
            {shown.map((widget) => (
              <WidgetBoundary key={widget.id} widget={widget}>
                <WidgetView
                  widget={widget}
                  ctx={ctx}
                  pending={pending[widget.id]}
                  dimmed={isWidgetDimmed(widget, page.groups, ctx)}
                  rejected={widget.id === rejectedId ? rejectedTone : null}
                  square={square}
                  armed={armed}
                  dispatcher={dispatcher}
                  onPress={onPress}
                />
              </WidgetBoundary>
            ))}
          </Layer>
        </Box>
      )}
    </Stage>
  );
}
