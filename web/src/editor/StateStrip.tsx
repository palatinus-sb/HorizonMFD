import styled from "@emotion/styled";
import type { MouseEvent } from "react";
import { keepsSquare, kindOf, resolveWidget } from "../widgets/registry";
import { effectiveTheme } from "../layout/presets";
import { layoutFontVars } from "../layout/fonts";
import { themeVars } from "../layout/theme";
import type { Layout, Widget, WidgetState } from "../layout/types";
import type { ResolveOptions } from "../widgets/kind";
import type { ValueContext } from "../layout/values";
import { cellStyle, useElementSize, WidgetCell } from "../viewer/gridParts";
import { useEditor } from "./store";

// The selected widget in each state, side by side, drawn like the canvas draws it (same cell and
// renderer), scaled down to fit. Clicking one shows that state on the canvas too; clicking it again
// goes back to the live state.

export const STATE_LABELS: Record<WidgetState, string> = {
  idle: "Standby",
  pressed: "Pressed",
  active: "Active",
  processing: "Processing",
};

/** px: the tallest a tile gets, and the cell size when the layout has no target screen. */
const MAX_TILE_HEIGHT = 64;
const FALLBACK_CELL = 96;
const GAP = 6;

const Strip = styled.div`
  flex: none;
  display: grid;
  grid-auto-columns: minmax(0, 1fr);
  grid-auto-flow: column;
  gap: ${GAP}px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--ant-color-split);
  background: var(--theme-background);
`;

const Tile = styled.button`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 0;
  padding: 4px 0;
  border: 1px solid transparent;
  border-radius: var(--ant-border-radius-sm);
  background: none;
  color: var(--ant-color-text-secondary);
  font: inherit;
  font-size: 11px;
  cursor: pointer;

  &:hover {
    border-color: var(--ant-color-border);
  }
  &[aria-pressed="true"] {
    border-color: var(--ant-color-primary);
    color: var(--ant-color-text);
  }
  /* The state the widget is in right now. */
  & > span[data-live="true"]::after {
    content: " •";
    color: var(--ant-color-success);
  }
`;

/** The tile's box, its size after scaling: the cell inside is drawn at full size and scaled. */
const Frame = styled.div`
  position: relative;
  overflow: hidden;
  pointer-events: none;

  & > div {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: 0 0;
  }
`;

/** The widget's size on its target screen, px (gutters around groups aside): on square cells where it keeps them. */
export function designSize(layout: Layout, widget: Widget): { width: number; height: number } {
  const { columns, rows, gap } = layout.grid;
  const fullW = layout.target ? (layout.target.width - gap * (columns + 1)) / columns : FALLBACK_CELL;
  const fullH = layout.target ? (layout.target.height - gap * (rows + 1)) / rows : FALLBACK_CELL;
  const side = Math.min(fullW, fullH);
  const [cellW, cellH] = layout.squareCells && keepsSquare(widget) ? [side, side] : [fullW, fullH];
  const { w, h } = widget.position;
  return { width: w * cellW + (w - 1) * gap, height: h * cellH + (h - 1) * gap };
}

interface PreviewProps {
  widget: Widget;
  ctx: ValueContext;
  /** Its size on its screen (designSize): drawn at that size, then scaled. */
  design: { width: number; height: number };
  scale: number;
  options?: ResolveOptions;
}

/** A widget drawn as the canvas draws it (its cell and renderer) at its design size, scaled down. */
export function WidgetPreview({ widget, ctx, design, scale, options = {} }: PreviewProps) {
  const resolved = resolveWidget(widget, ctx, options);
  const Renderer = kindOf(widget).Renderer;
  const held = options.forced === "pressed";
  return (
    <Frame style={{ width: design.width * scale, height: design.height * scale }} aria-hidden>
      <WidgetCell
        data-kind={widget.kind}
        data-state={resolved.state}
        data-inert={resolved.inert || undefined}
        data-pressed={held}
        data-animation={resolved.animation}
        style={{ ...cellStyle(widget, resolved), width: design.width, height: design.height, transform: `scale(${scale})` }}
      >
        <Renderer widget={widget} resolved={resolved} pressed={held} />
      </WidgetCell>
    </Frame>
  );
}

interface Props {
  layout: Layout;
  widget: Widget;
  ctx: ValueContext;
  /** Whether the widget's group is dimmed right now. */
  dimmed: boolean;
}

export function StateStrip({ layout, widget, ctx, dimmed }: Props) {
  const { ref, size } = useElementSize<HTMLDivElement>();
  const preview = useEditor((s) => (s.preview?.id === widget.id ? s.preview.state : null));
  const setPreview = useEditor((s) => s.setPreview);
  const states = kindOf(widget).states ?? [];
  const live = resolveWidget(widget, ctx, { dimmed }).state;

  const onPick = (e: MouseEvent<HTMLButtonElement>) => {
    const state = e.currentTarget.dataset.state as WidgetState;
    setPreview(state === preview ? null : { id: widget.id, state });
  };

  const design = designSize(layout, widget);
  // The strip's content width (its padding is 12px a side), shared by the tiles.
  const column = (size.width - 24 - GAP * (states.length - 1)) / states.length;
  const scale = Math.min(1, column / design.width, MAX_TILE_HEIGHT / design.height);

  return (
    <Strip ref={ref} style={{ ...themeVars(effectiveTheme(layout, ctx)), ...layoutFontVars(layout.font) }} role="group" aria-label="The widget in each state (click to show it on the canvas)">
      {size.width > 0 &&
        states.map((state) => {
          const label = kindOf(widget).stateLabels?.[state] ?? STATE_LABELS[state];
          return (
            <Tile key={state} type="button" data-state={state} aria-pressed={preview === state} onClick={onPick} title={`Show ${label.toLowerCase()} on the canvas`}>
              <WidgetPreview widget={widget} ctx={ctx} design={design} scale={scale} options={{ dimmed, forced: state }} />
              <span data-live={live === state}>{label}</span>
            </Tile>
          );
        })}
    </Strip>
  );
}
