import styled from "@emotion/styled";
import { useRef, type PointerEvent } from "react";
import type { InputDispatcher } from "../hub/InputDispatcher";
import { fitBox, rotateDelta } from "../layout/fit";
import { groupOf, isGroupDisabled } from "../layout/groups";
import { buttonLook } from "../layout/looks";
import { resolveWidget, type PendingPress } from "../layout/states";
import { INTERACTIVE_TYPES, type Group, type Layout, type Page, type Widget } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { pageGutters } from "../layout/spacing";
import { area, Box, CellOutline, cellAtIndex, cellStyle, frameStyle, GroupFrame, gridTemplate, Layer, useElementSize, WidgetCell } from "./gridParts";
import { usePress } from "./usePress";
import { rendererFor } from "./widgets/registry";

const Stage = styled.div<{ rotated: boolean }>`
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  /* The browser may pan across the page swipe, never along it (that's ours). */
  touch-action: ${(p) => (p.rotated ? "pan-x" : "pan-y")};
  user-select: none;
  -webkit-user-select: none;
`;

interface WidgetViewProps {
  widget: Widget;
  ctx: ValueContext;
  pending: PendingPress | undefined;
  groupDisabled: boolean;
  rejected: boolean;
  dispatcher: InputDispatcher;
  onPress: (widget: Widget) => void;
}

function WidgetView({ widget, ctx, pending, groupDisabled, rejected, dispatcher, onPress }: WidgetViewProps) {
  const interactive = INTERACTIVE_TYPES.includes(widget.type);
  const { pressed, handlers } = usePress(widget, groupDisabled || !interactive, dispatcher, onPress);
  const resolved = resolveWidget(widget, ctx, { pending, groupDisabled, pressed });
  const Renderer = rendererFor(widget);
  return (
    <WidgetCell
      data-widget-id={widget.id}
      data-widget-type={widget.type}
      data-type={widget.type}
      data-look={buttonLook(widget)}
      data-state={resolved.state}
      data-inert={resolved.inert || undefined}
      data-pressed={pressed}
      data-rejected={rejected || undefined}
      data-animation={resolved.animation}
      data-interactive={interactive}
      style={cellStyle(widget, resolved)}
      role={interactive ? "button" : undefined}
      aria-disabled={interactive ? resolved.inert : undefined}
      {...(interactive ? handlers : {})}
    >
      <Renderer widget={widget} resolved={resolved} pressed={pressed} />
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
  dispatcher: InputDispatcher;
  onPress: (widget: Widget) => void;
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
export function ViewerGrid({ layout, page, ctx, pending, rejectedId = null, dispatcher, onPress, onSwipe, rotated = false }: Props) {
  const { ref, size } = useElementSize<HTMLDivElement>();
  const box = fitBox(size, layout.target);
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);
  const { columns, rows } = layout.grid;

  const gridStyle = gridTemplate(pageGutters(layout.grid, page.groups));

  const groupStates = new Map(page.groups.map((g) => [g.id, isGroupDisabled(g, ctx)]));

  const groupDisabled = (w: Widget) => {
    const group = groupOf(w, page.groups);
    return group ? (groupStates.get(group.id) ?? false) : false;
  };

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
    <Stage ref={ref} rotated={rotated} onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}>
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
              <GroupFrame
                key={g.id}
                data-group-id={g.id}
                data-frame={g.frame}
                data-title-placement={g.titlePlacement ?? "top-left"}
                data-disabled={groupStates.get(g.id) ?? false}
                style={{ ...frameStyle(g), background: g.style?.background, borderColor: g.style?.border }}
              >
                {g.title && <span>{g.title}</span>}
              </GroupFrame>
            ))}
          </Layer>
          <Layer style={gridStyle}>
            {page.widgets.map((widget) => (
              <WidgetView
                key={widget.id}
                widget={widget}
                ctx={ctx}
                pending={pending[widget.id]}
                groupDisabled={groupDisabled(widget)}
                rejected={widget.id === rejectedId}
                dispatcher={dispatcher}
                onPress={onPress}
              />
            ))}
          </Layer>
        </Box>
      )}
    </Stage>
  );
}
