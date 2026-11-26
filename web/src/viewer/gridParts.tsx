import { keyframes } from "@emotion/react";
import styled from "@emotion/styled";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { GRID_PADDING, type Size } from "../layout/fit";
import type { ResolvedWidget } from "../layout/states";
import type { Cell, GridSize, Widget } from "../layout/types";

// The pieces of a layout grid, shared by the viewer (ViewerGrid) and the editor (EditorCanvas), so a
// layout looks the same in both.

const pulse = keyframes`
  50% { filter: brightness(1.5); }
`;
const blink = keyframes`
  50% { opacity: 0.3; }
`;

/** The fitted box the grid layers sit in. */
export const Box = styled.div`
  position: absolute;
  box-sizing: border-box;
`;

/** One CSS Grid layer over the whole box: cell outlines, groups, widgets. */
export const Layer = styled.div`
  position: absolute;
  inset: 0;
  display: grid;
  box-sizing: border-box;
`;

export const CellOutline = styled.div`
  border: 1px dashed var(--theme-border);
  border-radius: 6px;
`;

export const GroupFrame = styled.div`
  position: relative;
  border: 1px solid var(--theme-frame);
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
    background: var(--theme-background);
    color: var(--theme-muted);
    font-size: 11px;
    letter-spacing: 0.08em;
  }
`;

export const WidgetCell = styled.div`
  position: relative;
  min-width: 0;
  min-height: 0;
  box-sizing: border-box;
  border: 1px solid var(--theme-border);
  border-radius: 6px;
  background: var(--theme-panel);
  color: var(--theme-text);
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
    border-color: var(--theme-active);
  }
  &[data-state="processing"] {
    border-color: var(--theme-processing);
  }
  &[data-state="disabled"] {
    opacity: 0.35;
  }
  &[data-pressed="true"] {
    filter: brightness(1.6);
  }
  /* A press that didn't reach the game (InputDispatcher, PressRejection). */
  &[data-rejected="true"] {
    border-color: var(--theme-rejected);
    animation: ${blink} 0.25s steps(1) 2;
  }
  &[data-animation="pulse"] {
    animation: ${pulse} 1.2s ease-in-out infinite;
  }
  &[data-animation="blink"] {
    animation: ${blink} 0.8s steps(1) infinite;
  }
`;

/** Where a cell rectangle goes on the CSS Grid (positions are 0-based). */
export function area(p: Cell): CSSProperties {
  return { gridColumn: `${p.x + 1} / span ${p.w}`, gridRow: `${p.y + 1} / span ${p.h}` };
}

/** The CSS Grid template for a layout's grid. */
export function gridTemplate({ columns, rows, gap }: GridSize): CSSProperties {
  return {
    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
    gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
    gap,
    padding: GRID_PADDING,
  };
}

/** Base and state colors, the zone color for bindings, and the glow. */
export function cellStyle(widget: Widget, resolved: ResolvedWidget): CSSProperties {
  const style = resolved.style;
  return {
    ...area(widget.position),
    background: style.background,
    color: style.foreground ?? resolved.zoneColor,
    borderColor: style.border ?? resolved.zoneColor,
    boxShadow: style.glow && resolved.state === "active" ? `0 0 12px ${style.glow}` : undefined,
  };
}

/** The size of an element, kept current with a ResizeObserver. */
export function useElementSize<T extends HTMLElement>() {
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
