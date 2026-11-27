import styled from "@emotion/styled";
import type { MouseEvent } from "react";
import { buttonLook } from "../layout/looks";
import { resolveWidget } from "../layout/states";
import { effectiveTheme } from "../layout/presets";
import { themeVars } from "../layout/theme";
import { statesFor, type Layout, type Widget, type WidgetState } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { cellStyle, useElementSize, WidgetCell } from "../viewer/gridParts";
import { rendererFor } from "../viewer/widgets/registry";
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

/** The widget's size on its target screen, px (gutters around groups aside). */
function designSize(layout: Layout, widget: Widget): { width: number; height: number } {
  const { columns, rows, gap } = layout.grid;
  const cellW = layout.target ? (layout.target.width - gap * (columns + 1)) / columns : FALLBACK_CELL;
  const cellH = layout.target ? (layout.target.height - gap * (rows + 1)) / rows : FALLBACK_CELL;
  const { w, h } = widget.position;
  return { width: w * cellW + (w - 1) * gap, height: h * cellH + (h - 1) * gap };
}

interface Props {
  layout: Layout;
  widget: Widget;
  ctx: ValueContext;
  /** Whether the widget's group is dimmed right now. */
  groupDisabled: boolean;
}

export function StateStrip({ layout, widget, ctx, groupDisabled }: Props) {
  const { ref, size } = useElementSize<HTMLDivElement>();
  const preview = useEditor((s) => (s.preview?.id === widget.id ? s.preview.state : null));
  const setPreview = useEditor((s) => s.setPreview);
  const states = statesFor(widget.type);
  const live = resolveWidget(widget, ctx, { groupDisabled }).state;

  const onPick = (e: MouseEvent<HTMLButtonElement>) => {
    const state = e.currentTarget.dataset.state as WidgetState;
    setPreview(state === preview ? null : { id: widget.id, state });
  };

  const design = designSize(layout, widget);
  // The strip's content width (its padding is 12px a side), shared by the tiles.
  const column = (size.width - 24 - GAP * (states.length - 1)) / states.length;
  const scale = Math.min(1, column / design.width, MAX_TILE_HEIGHT / design.height);
  const Renderer = rendererFor(widget);

  return (
    <Strip ref={ref} style={themeVars(effectiveTheme(layout, ctx))} role="group" aria-label="The widget in each state (click to show it on the canvas)">
      {size.width > 0 &&
        states.map((state) => {
          const label = STATE_LABELS[state];
          const resolved = resolveWidget(widget, ctx, { groupDisabled, forced: state });
          return (
            <Tile key={state} type="button" data-state={state} aria-pressed={preview === state} onClick={onPick} title={`Show ${label.toLowerCase()} on the canvas`}>
              <Frame style={{ width: design.width * scale, height: design.height * scale }} aria-hidden>
                <WidgetCell
                  data-type={widget.type}
                  data-look={buttonLook(widget)}
                  data-state={state}
                  data-inert={resolved.inert || undefined}
                  data-pressed={state === "pressed"}
                  data-animation={resolved.animation}
                  style={{ ...cellStyle(widget, resolved), width: design.width, height: design.height, transform: `scale(${scale})` }}
                >
                  <Renderer widget={widget} resolved={resolved} pressed={state === "pressed"} />
                </WidgetCell>
              </Frame>
              <span data-live={live === state}>{label}</span>
            </Tile>
          );
        })}
    </Strip>
  );
}
