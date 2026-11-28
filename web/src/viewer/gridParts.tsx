import { keyframes } from "@emotion/react";
import styled from "@emotion/styled";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Size } from "../layout/fit";
import { widgetFontVars } from "../layout/fonts";
import { groupRoom, TITLE_HEIGHT, type Gutters } from "../layout/spacing";
import type { Resolved } from "../widgets/kind";
import type { Cell, Group, Widget } from "../layout/types";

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
  border: 1px dashed var(--theme-frame);
  border-radius: 6px;
`;

/** A group's frame: its cells grown by its inset (frameStyle), in the room the gutters keep for it. */
export const GroupFrame = styled.div`
  position: relative;
  box-sizing: border-box;
  border: 1px solid var(--theme-frame);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.02);

  &[data-disabled="true"] {
    opacity: 0.4;
  }
  /* The title sits on the frame line, half of it in the room above the frame (layout/spacing.ts). */
  & > span {
    position: absolute;
    top: ${-TITLE_HEIGHT / 2}px;
    left: 10px;
    box-sizing: border-box;
    max-width: calc(100% - 20px);
    overflow: hidden;
    padding: 0 6px;
    background: var(--theme-background);
    color: var(--theme-muted);
    font-size: 11px;
    line-height: ${TITLE_HEIGHT}px;
    letter-spacing: 0.08em;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  &[data-title-placement="top-center"] > span {
    left: 50%;
    transform: translateX(-50%);
  }
  &[data-title-placement="bottom-left"] > span {
    top: auto;
    bottom: ${-TITLE_HEIGHT / 2}px;
  }
  &[data-title-placement="inside"] > span {
    top: 4px;
    background: none;
  }
`;

/**
 * A widget's cell. Each kind draws its own frame (web/src/widgets/); the cell carries the state
 * hooks (`data-*`) and the kind's color as `--widget-color` (cellStyle).
 */
export const WidgetCell = styled.div`
  position: relative;
  min-width: 0;
  min-height: 0;
  box-sizing: border-box;
  border-radius: 6px;
  background: transparent;
  color: var(--theme-text);
  /* The text font: the widget's own, else the layout's (layout/fonts.ts). Kinds scale their text sizes by --text-scale. */
  --text-scale: var(--widget-text-scale, var(--layout-text-scale, 1));
  font-family: var(--widget-font, var(--layout-font, inherit));
  transition: filter 80ms, opacity 150ms;

  &[data-interactive="true"] {
    cursor: pointer;
    touch-action: none;
  }
  /* In a dimmed group (Group.disabledWhen): presses are ignored. */
  &[data-inert="true"] {
    opacity: 0.35;
  }
  &[data-pressed="true"] {
    filter: brightness(1.6);
  }
  /* A held button already shows the pressed look: no extra brightening. */
  &[data-state="pressed"] {
    filter: none;
  }
  /* A press that didn't reach the game (InputDispatcher, PressRejection): the kind shows it, the cell blinks. */
  &[data-rejected="true"] {
    animation: ${blink} 0.25s steps(1) 2;
  }
  &[data-animation="pulse"] {
    animation: ${pulse} 1.2s ease-in-out infinite;
  }
  &[data-animation="blink"] {
    animation: ${blink} 0.8s steps(1) infinite;
  }
`;

/**
 * Where a cell rectangle goes on the CSS Grid (positions are 0-based). The tracks alternate gutter,
 * cell, gutter, … (gridTemplate), so cell `x` is track `2x + 2`.
 */
export function area(p: Cell): CSSProperties {
  return { gridColumn: `${2 * p.x + 2} / ${2 * (p.x + p.w) + 1}`, gridRow: `${2 * p.y + 2} / ${2 * (p.y + p.h) + 1}` };
}

/** The `index`th cell of a grid, row by row: for drawing every cell's outline. */
export function cellAtIndex(index: number, columns: number): Cell {
  return { x: index % columns, y: Math.floor(index / columns), w: 1, h: 1 };
}

/** A group frame's place: its cells, grown by its inset (layout/spacing.ts) into the gutters around them. */
export function frameStyle(group: Pick<Group, "position" | "frame" | "title" | "titlePlacement" | "style">): CSSProperties {
  const { inset } = groupRoom(group);
  return { ...area(group.position), margin: `${-inset.top}px ${-inset.right}px ${-inset.bottom}px ${-inset.left}px` };
}

function tracks(gutters: number[]): string {
  return gutters.map((g, i) => (i === 0 ? `${g}px` : `minmax(0, 1fr) ${g}px`)).join(" ");
}

/** The CSS Grid template for a page: its gutters (layout/spacing.ts, pageGutters) around equal cells. */
export function gridTemplate(gutters: Gutters): CSSProperties {
  return { gridTemplateColumns: tracks(gutters.columns), gridTemplateRows: tracks(gutters.rows) };
}

/** Square cells (Layout.squareCells): the side of each, px, and the gutters between them. */
export interface SquareCells {
  side: number;
  gutters: Gutters;
}

/**
 * The square cells a grid of `box` has (Layout.squareCells): as big as the smaller side of its
 * cells, like `object-fit: contain`. Null without the option, or before the box has a size.
 */
export function squareCells(box: Size, gutters: Gutters, on: boolean | undefined): SquareCells | null {
  if (!on) return null;
  const cell = (length: number, list: number[]) => (length - list.reduce((sum, g) => sum + g, 0)) / Math.max(1, list.length - 1);
  const side = Math.min(cell(box.width, gutters.columns), cell(box.height, gutters.rows));
  return side > 0 ? { side, gutters } : null;
}

/** A widget's size on square cells: its cells and the gutters between them, centered in its area. */
function squareStyle(p: Cell, { side, gutters }: SquareCells): CSSProperties {
  const inner = (list: number[], from: number, count: number) => list.slice(from + 1, from + count).reduce((sum, g) => sum + g, 0);
  return {
    width: p.w * side + inner(gutters.columns, p.x, p.w),
    height: p.h * side + inner(gutters.rows, p.y, p.h),
    justifySelf: "center",
    alignSelf: "center",
  };
}

/**
 * Where the cell goes (on square cells, its square part of it), and the kind's color (a frame, a
 * lamp or a fill) as `--widget-color`.
 */
export function cellStyle(widget: Widget, resolved: Resolved, square: SquareCells | null = null): CSSProperties {
  const placed = square ? { ...area(widget.position), ...squareStyle(widget.position, square) } : area(widget.position);
  const style = "font" in widget && widget.font ? { ...placed, ...widgetFontVars(widget.font) } : placed;
  return resolved.color === undefined ? style : ({ ...style, "--widget-color": resolved.color } as CSSProperties);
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
