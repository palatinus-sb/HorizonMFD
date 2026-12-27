import { keyframes } from "@emotion/react";
import styled from "@emotion/styled";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Size } from "../layout/fit";
import { groupFontVars, widgetFontVars } from "../layout/fonts";
import { borderWidth, groupRoom, titleHeight, type Gutters } from "../layout/spacing";
import type { Resolved } from "../widgets/kind";
import { keepsSquare } from "../widgets/registry";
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

/**
 * A group's frame: its cells grown by its inset (frameStyle), in the room the gutters keep for it.
 * Each frame style (data-frame) draws in --c (the frame color), --bw wide (its line), with --fill
 * (the fill) when set.
 */
export const GroupFrame = styled.div`
  --c: var(--frame-c, var(--theme-frame));
  position: relative;
  box-sizing: border-box;
  border-radius: 8px;

  &[data-frame="line"] {
    border: var(--bw) solid var(--c);
    background: var(--fill, rgba(255, 255, 255, 0.02));
  }
  &[data-frame="none"] {
    border-radius: 10px;
    background: var(--fill, color-mix(in srgb, var(--c) 14%, transparent));
  }
  /* Cut corners: the outline is a clipped layer with the inside over it, --bw in. */
  &[data-frame="chamfer"] {
    border-radius: 0;
  }
  &[data-frame="chamfer"]::before,
  &[data-frame="chamfer"]::after {
    content: "";
    position: absolute;
    clip-path: polygon(14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%, 0 14px);
  }
  &[data-frame="chamfer"]::before {
    inset: 0;
    background: var(--c);
  }
  &[data-frame="chamfer"]::after {
    --cut: calc(14px - var(--bw) * 0.414);
    inset: var(--bw);
    clip-path: polygon(var(--cut) 0, 100% 0, 100% calc(100% - var(--cut)), calc(100% - var(--cut)) 100%, 0 100%, 0 var(--cut));
    background:
      linear-gradient(var(--fill, transparent) 0 0),
      linear-gradient(180deg, color-mix(in srgb, var(--c) 10%, var(--theme-background)), var(--theme-background) 70%);
  }
  /* Corner ticks. */
  &[data-frame="brackets"] {
    border-radius: 0;
    background-color: var(--fill, color-mix(in srgb, var(--c) 4%, transparent));
    background-image:
      linear-gradient(var(--c) 0 0), linear-gradient(var(--c) 0 0), linear-gradient(var(--c) 0 0), linear-gradient(var(--c) 0 0),
      linear-gradient(var(--c) 0 0), linear-gradient(var(--c) 0 0), linear-gradient(var(--c) 0 0), linear-gradient(var(--c) 0 0);
    --tick: calc(16px + var(--bw));
    background-size:
      var(--tick) var(--bw), var(--bw) var(--tick), var(--tick) var(--bw), var(--bw) var(--tick),
      var(--tick) var(--bw), var(--bw) var(--tick), var(--tick) var(--bw), var(--bw) var(--tick);
    background-position: top left, top left, top right, top right, bottom left, bottom left, bottom right, bottom right;
    background-repeat: no-repeat;
  }
  /* A metal panel with a screw in each corner. */
  &[data-frame="plate"] {
    border: var(--bw) solid color-mix(in srgb, var(--c) 45%, transparent);
    background:
      linear-gradient(var(--fill, transparent) 0 0),
      linear-gradient(180deg, color-mix(in srgb, var(--c) 18%, #1a2028), color-mix(in srgb, var(--c) 8%, #0d1015));
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.06), inset 0 -1px 0 rgb(0 0 0 / 0.6), 0 6px 14px rgb(0 0 0 / 0.5);
  }
  &[data-frame="plate"]::before {
    --screw: radial-gradient(circle at 35% 35%, #a3acb6, #3a4048 3px, transparent 4px);
    content: "";
    position: absolute;
    inset: 3px;
    background: var(--screw) top left, var(--screw) top right, var(--screw) bottom left, var(--screw) bottom right;
    background-size: 8px 8px;
    background-repeat: no-repeat;
  }
  /* Hazard stripes around the inside. */
  &[data-frame="hazard"] {
    --c: var(--frame-c, var(--theme-processing));
    border-radius: 4px;
    background: repeating-linear-gradient(-45deg, color-mix(in srgb, var(--c) 75%, transparent) 0 7px, transparent 7px 14px);
  }
  &[data-frame="hazard"]::before {
    content: "";
    position: absolute;
    inset: var(--bw);
    border-radius: 2px;
    background: linear-gradient(var(--fill, transparent) 0 0) var(--theme-background);
  }

  &[data-disabled="true"] {
    opacity: 0.4;
  }
  /* The title sits on the frame line, half of it in the room above the frame (layout/spacing.ts). */
  & > span {
    position: absolute;
    z-index: 1;
    top: calc(var(--title-h) / -2);
    left: 10px;
    box-sizing: border-box;
    max-width: calc(100% - 20px);
    overflow: hidden;
    padding: 0 6px;
    background: var(--theme-background);
    color: var(--title-c, var(--theme-muted));
    font-family: var(--group-font, var(--layout-font, inherit));
    font-size: calc(11px * var(--group-text-scale, 1));
    line-height: var(--title-h);
    letter-spacing: 0.08em;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  &[data-title-upper="true"] > span {
    font-weight: 600;
    letter-spacing: 0.22em;
    text-transform: uppercase;
  }
  &[data-frame="plate"] > span {
    border-radius: 2px;
    background: color-mix(in srgb, var(--c) 18%, #1a2028);
  }
  &[data-title-placement="top-center"] > span {
    left: 50%;
    transform: translateX(-50%);
  }
  &[data-title-placement="bottom-left"] > span {
    top: auto;
    bottom: calc(var(--title-h) / -2);
  }
  &[data-title-placement="inside"] > span {
    top: 4px;
    background: none;
  }
  &[data-frame="chamfer"][data-title-placement="inside"] > span,
  &[data-frame="hazard"][data-title-placement="inside"] > span {
    top: 6px;
  }
`;

/** What the viewer and the editor put on a group's frame: its place, look and title hooks. */
export function groupFrameProps(g: Group): Record<`data-${string}`, string | boolean> & { style: CSSProperties } {
  return {
    "data-group-id": g.id,
    "data-frame": g.frame,
    "data-title-placement": g.titlePlacement ?? "top-left",
    "data-title-upper": g.titleUpper ?? false,
    style: {
      ...frameStyle(g),
      ...groupFontVars(g.font),
      "--title-h": `${titleHeight(g)}px`,
      "--bw": `${borderWidth(g)}px`,
      ...(g.style?.border ? { "--frame-c": g.style.border } : {}),
      ...(g.style?.background ? { "--fill": g.style.background } : {}),
      ...(g.titleColor ? { "--title-c": g.titleColor } : {}),
    } as CSSProperties,
  };
}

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
  /* Kinds' text shrinks with a small cell (widgets/parts.tsx, fitText). Its size is its grid area's, never its content's. */
  container-type: size;
  /* The text font: the widget's own, else the layout's (layout/fonts.ts). Kinds scale their text sizes by --text-scale. */
  --text-scale: var(--widget-text-scale, var(--layout-text-scale, 1));
  font-family: var(--widget-font, var(--layout-font, inherit));
  transition: filter 80ms, opacity 150ms;

  &[data-interactive="true"] {
    cursor: pointer;
    touch-action: none;
    /* Presses show on the widget itself: no browser tap flash or focus ring. */
    -webkit-tap-highlight-color: transparent;
    outline: none;
    user-select: none;
  }
  /* Dimmed by its own condition or its group's (layout/groups.ts, isWidgetDimmed): presses are ignored. */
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
  /* Refused only because the game isn't focused: the kinds' ring (--press-rejected) is a warning, not an error. */
  &[data-rejected-tone="warning"] {
    --press-rejected: var(--theme-processing);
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
export function frameStyle(group: Pick<Group, "position" | "frame" | "title" | "titlePlacement" | "style" | "font">): CSSProperties {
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
 * Where the cell goes (on square cells, its square part of it, unless the widget fills its area:
 * keepsSquare), and the kind's color (a frame, a lamp or a fill) as `--widget-color`.
 */
export function cellStyle(widget: Widget, resolved: Resolved, square: SquareCells | null = null): CSSProperties {
  // The cells it spans, so its text can size by one grid cell (widgets/parts.tsx, fitText).
  const span = { "--span-w": widget.position.w, "--span-h": widget.position.h } as CSSProperties;
  const squared = square && keepsSquare(widget) ? square : null;
  const placed = { ...(squared ? { ...area(widget.position), ...squareStyle(widget.position, squared) } : area(widget.position)), ...span };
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
