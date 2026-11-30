import styled from "@emotion/styled";
import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { clampWidth, INSPECTOR_WIDTH } from "./panelWidth";

// The side panel's left edge: drag it to make the panel wider or narrower, double-click for the
// default. With the keyboard: arrows (Shift for bigger steps), Home and End.

const STEP = 16;
const BIG_STEP = 64;

const Handle = styled.div`
  position: absolute;
  top: 0;
  bottom: 0;
  left: -4px;
  z-index: 2;
  width: 8px;
  cursor: col-resize;
  touch-action: none;

  /* The line, over the panel's border. */
  &::after {
    content: "";
    position: absolute;
    top: 0;
    bottom: 0;
    left: 3px;
    width: 2px;
    background: transparent;
    transition: background 0.15s;
  }
  &:hover::after,
  &:focus-visible::after,
  &[data-dragging="true"]::after {
    background: var(--ant-color-primary);
  }
  &:focus-visible {
    outline: none;
  }
`;

interface Props {
  width: number;
  /** While dragging. */
  onResize: (width: number) => void;
  /** When it settles: saved. */
  onCommit: (width: number) => void;
  onReset: () => void;
  /** The drag started or ended (to stop text selection elsewhere meanwhile). */
  onDragging?: (dragging: boolean) => void;
}

export function ResizeHandle({ width, onResize, onCommit, onReset, onDragging }: Props) {
  const drag = useRef<{ x: number; width: number; last: number } | null>(null);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.dataset.dragging = "true";
    drag.current = { x: e.clientX, width, last: width };
    onDragging?.(true);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    // The panel is on the right: dragging left makes it wider.
    d.last = clampWidth(d.width + d.x - e.clientX);
    onResize(d.last);
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    delete e.currentTarget.dataset.dragging;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    onDragging?.(false);
    onCommit(d.last);
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? BIG_STEP : STEP;
    const next =
      e.key === "ArrowLeft" ? width + step : e.key === "ArrowRight" ? width - step : e.key === "Home" ? INSPECTOR_WIDTH.max : e.key === "End" ? INSPECTOR_WIDTH.min : undefined;
    if (next === undefined) return;
    // Not the editor's arrow keys (they move the selected widget).
    e.preventDefault();
    e.stopPropagation();
    onCommit(next);
  };

  return (
    <Handle
      role="separator"
      aria-orientation="vertical"
      aria-label="Side panel width"
      aria-valuemin={INSPECTOR_WIDTH.min}
      aria-valuemax={INSPECTOR_WIDTH.max}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize (double-click: default width)"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={onReset}
      onKeyDown={key}
    />
  );
}
