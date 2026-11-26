import { keyframes } from "@emotion/react";
import styled from "@emotion/styled";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import type { InputDispatcher } from "../hub/InputDispatcher";
import { fitBox, rotateDelta, type Size } from "../layout/fit";
import { groupOf, isGroupDisabled } from "../layout/groups";
import { resolveWidget, type PendingPress, type ResolvedWidget } from "../layout/states";
import { INTERACTIVE_TYPES, type Cell, type Group, type Layout, type Page, type Widget } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { usePress } from "./usePress";
import { rendererFor } from "./widgets/registry";

const PADDING = 12;

const pulse = keyframes`
  50% { filter: brightness(1.5); }
`;
const blink = keyframes`
  50% { opacity: 0.3; }
`;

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

const Box = styled.div`
  position: absolute;
  box-sizing: border-box;
`;

const Layer = styled.div`
  position: absolute;
  inset: 0;
  display: grid;
  box-sizing: border-box;
`;

const CellOutline = styled.div`
  border: 1px dashed #2a313b;
  border-radius: 6px;
`;

const GroupFrame = styled.div`
  position: relative;
  border: 1px solid #3a434f;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.02);
  /* The frame sits in the gap around its cells. */
  margin: -6px;

  &[data-disabled="true"] {
    opacity: 0.4;
  }
  & > span {
    position: absolute;
    top: -9px;
    left: 10px;
    padding: 0 6px;
    background: #0b0e12;
    color: #9aa5b1;
    font-size: 11px;
    letter-spacing: 0.08em;
  }
`;

const WidgetCell = styled.div`
  position: relative;
  min-width: 0;
  min-height: 0;
  box-sizing: border-box;
  border: 1px solid #2a313b;
  border-radius: 6px;
  background: #12161c;
  color: #e6edf3;
  transition: filter 80ms, opacity 150ms;

  &[data-interactive="true"] {
    cursor: pointer;
    touch-action: none;
  }
  &[data-type="label"] {
    border-color: transparent;
    background: transparent;
  }
  &[data-state="active"] {
    border-color: #3dd68c;
  }
  &[data-state="processing"] {
    border-color: #f5a524;
  }
  &[data-state="disabled"] {
    opacity: 0.35;
  }
  &[data-stale="true"] {
    opacity: 0.5;
    border-style: dashed;
  }
  &[data-pressed="true"] {
    filter: brightness(1.6);
  }
  /* A press that didn't reach the game (InputDispatcher, PressRejection). */
  &[data-rejected="true"] {
    border-color: #f85149;
    animation: ${blink} 0.25s steps(1) 2;
  }
  &[data-animation="pulse"] {
    animation: ${pulse} 1.2s ease-in-out infinite;
  }
  &[data-animation="blink"] {
    animation: ${blink} 0.8s steps(1) infinite;
  }
`;

function area(p: Cell): CSSProperties {
  return { gridColumn: `${p.x + 1} / span ${p.w}`, gridRow: `${p.y + 1} / span ${p.h}` };
}

/** Base and state colors, the zone color for bindings, and the glow. */
function cellStyle(widget: Widget, resolved: ResolvedWidget): CSSProperties {
  const style = resolved.style;
  return {
    ...area(widget.position),
    background: style.background,
    color: style.foreground ?? resolved.zoneColor,
    borderColor: style.border ?? resolved.zoneColor,
    boxShadow: style.glow && resolved.state === "active" ? `0 0 12px ${style.glow}` : undefined,
  };
}

interface WidgetViewProps {
  widget: Widget;
  resolved: ResolvedWidget;
  rejected: boolean;
  dispatcher: InputDispatcher;
  onPress: (widget: Widget) => void;
}

const WidgetView = memo(function WidgetView({ widget, resolved, rejected, dispatcher, onPress }: WidgetViewProps) {
  const interactive = INTERACTIVE_TYPES.includes(widget.type);
  const { pressed, handlers } = usePress(widget, resolved.inert || !interactive, dispatcher, onPress);
  const Renderer = rendererFor(widget.type);
  return (
    <WidgetCell
      data-widget-id={widget.id}
      data-widget-type={widget.type}
      data-type={widget.type}
      data-state={resolved.state}
      data-stale={resolved.stale}
      data-pressed={pressed}
      data-rejected={rejected || undefined}
      data-animation={resolved.animation}
      data-interactive={interactive}
      className={resolved.style.className}
      style={cellStyle(widget, resolved)}
      role={interactive ? "button" : undefined}
      aria-disabled={interactive ? resolved.inert : undefined}
      {...(interactive ? handlers : {})}
    >
      <Renderer widget={widget} resolved={resolved} pressed={pressed} />
    </WidgetCell>
  );
});

/** The size of an element, kept current with a ResizeObserver. */
function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    // Measure now: the observer only reports later, and the grid needs a size to render. The
    // client size, not the bounding box: in a turned viewer the box is turned too.
    setSize({ width: element.clientWidth, height: element.clientHeight });
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width: Math.round(width), height: Math.round(height) });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, size };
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
  const box = useMemo(() => fitBox(size, layout.target), [size, layout.target]);
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);
  const { columns, rows, gap } = layout.grid;

  const gridStyle = useMemo<CSSProperties>(
    () => ({
      gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
      gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
      gap,
      padding: PADDING,
    }),
    [columns, rows, gap],
  );

  const groupStates = useMemo(() => new Map(page.groups.map((g) => [g.id, isGroupDisabled(g, ctx)])), [page.groups, ctx]);

  const resolved = useMemo(
    () =>
      page.widgets.map((w) => {
        const group = groupOf(w, page.groups);
        return { widget: w, resolved: resolveWidget(w, ctx, pending[w.id], group ? groupStates.get(group.id) : false) };
      }),
    [page.widgets, page.groups, ctx, pending, groupStates],
  );

  const onPointerDown = useCallback((e: PointerEvent) => {
    if ((e.target as Element).closest('[data-interactive="true"]')) return;
    swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  }, []);
  const onPointerUp = useCallback(
    (e: PointerEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || start.id !== e.pointerId) return;
    const moved = { dx: e.clientX - start.x, dy: e.clientY - start.y };
    const { dx, dy } = rotated ? rotateDelta(moved.dx, moved.dy) : moved;
    if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > 2 * Math.abs(dy)) onSwipe(dx < 0 ? 1 : -1);
    },
    [onSwipe, rotated],
  );
  const onPointerCancel = useCallback(() => {
    swipe.current = null;
  }, []);

  return (
    <Stage ref={ref} rotated={rotated} onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}>
      {size.width > 0 && (
        <Box style={{ left: box.left, top: box.top, width: box.width, height: box.height }} data-page-id={page.id}>
          {page.widgets.length === 0 && (
            <Layer style={gridStyle} aria-hidden>
              {Array.from({ length: columns * rows }, (_, i) => (
                <CellOutline key={i} />
              ))}
            </Layer>
          )}
          <Layer style={gridStyle} aria-hidden>
            {page.groups.map((g: Group) => (
              <GroupFrame
                key={g.id}
                data-group-id={g.id}
                data-frame={g.frame}
                data-disabled={groupStates.get(g.id) ?? false}
                className={g.className}
                style={{ ...area(g.position), background: g.style?.background, borderColor: g.style?.border }}
              >
                {g.title && <span>{g.title}</span>}
              </GroupFrame>
            ))}
          </Layer>
          <Layer style={gridStyle}>
            {resolved.map(({ widget, resolved: r }) => (
              <WidgetView key={widget.id} widget={widget} resolved={r} rejected={widget.id === rejectedId} dispatcher={dispatcher} onPress={onPress} />
            ))}
          </Layer>
        </Box>
      )}
    </Stage>
  );
}
