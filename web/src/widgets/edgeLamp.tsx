import styled from "@emotion/styled";
import type { CSSProperties } from "react";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { DataBinding, EdgeLamp, EdgeSide, LampLook, TextAlign } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { Body, fitPx, Main, Sub } from "./parts";
import { base, defineKind, LAMP_STATE_LABELS, LAMP_STATES, lampLit, litBy, type RendererProps, type ResolveOptions, type Resolved } from "./kind";

export interface LampResolved extends Resolved {
  lit: boolean;
  label?: string;
  sublabel?: string;
  /** The unlit look's color, drawn as `--unlit-color` (lampVars). */
  unlitColor?: string;
}

/** What the lamps share: a condition, a lit color, an unlit look and (some of) a label and a second line. */
export interface LampFields {
  lit?: EdgeLamp["lit"];
  color?: string;
  unlit?: LampLook;
  label?: string;
  sublabel?: string;
}

/** A lamp resolved: lit or not (or as previewed), with the text and colors for that. */
export function resolveLamp(w: LampFields, ctx: ValueContext, o: ResolveOptions, binding?: DataBinding, upper = false): LampResolved {
  const lit = lampLit(() => litBy(w.lit, ctx), o);
  const label = lit ? w.label : (w.unlit?.label ?? w.label);
  const sublabel = lit ? w.sublabel : (w.unlit?.sublabel ?? w.sublabel);
  return {
    ...base(lit ? "active" : "idle", o, { color: w.color ?? LAMP_COLOR }),
    lit,
    label: label === undefined ? undefined : renderTemplate(label, ctx, binding, upper),
    sublabel: sublabel === undefined ? undefined : renderTemplate(sublabel, ctx, binding, upper),
    unlitColor: w.unlit?.color,
  };
}

/** The unlit color as a CSS variable, when set (else each kind's own dim look). */
export function lampVars(resolved: LampResolved): CSSProperties | undefined {
  return resolved.unlitColor ? ({ "--unlit-color": resolved.unlitColor } as CSSProperties) : undefined;
}

/** A lamp's glow in its color (the cell's --widget-color). */
export const glow = (px: number) => `0 0 ${px}px color-mix(in srgb, var(--widget-color) 70%, transparent)`;

/** The lamp color when a lamp doesn't set one. */
export const LAMP_COLOR = themeRef("active");

/** The bar's width, px, when a lamp doesn't set one. */
export const DEFAULT_WIDTH = 4;
/** The bar's distance from the cell's edge, and from the text when it follows the text. */
const EDGE_GAP = 6;
/** The bar's inset from each end when it follows the cell, as before sides and lengths could be chosen. */
const CELL_INSET = 14;
/** The bar's length when it follows the cell, in % of the side. */
export const CELL_LENGTH = 100 - 2 * CELL_INSET;

const TEXT_ALIGN: Record<EdgeSide, TextAlign> = { left: "left", right: "right", top: "center", bottom: "center" };

const EdgeBody = styled(Body)`
  position: relative;
  &[data-edge="left"] {
    padding-left: calc(var(--edge-w) + ${EDGE_GAP * 2}px);
  }
  &[data-edge="right"] {
    padding-right: calc(var(--edge-w) + ${EDGE_GAP * 2}px);
  }
  /* A bar on the top or bottom edge takes the text with it, as left and right do. */
  &[data-edge="top"] {
    justify-content: flex-start;
    padding-top: calc(var(--edge-w) + ${EDGE_GAP * 2}px);
  }
  &[data-edge="bottom"] {
    justify-content: flex-end;
    padding-bottom: calc(var(--edge-w) + ${EDGE_GAP * 2}px);
  }
  &[data-lit="false"] > div > span:first-of-type {
    color: var(--unlit-color, var(--theme-muted));
  }
  &[data-lit="false"][data-unlit-color="true"] > div > span + span {
    color: color-mix(in srgb, var(--unlit-color) 65%, white);
  }
  &[data-lit="true"] > div > span + span {
    color: color-mix(in srgb, var(--widget-color) 65%, white);
  }
`;

/** The text lines; the bar is drawn beside it when it follows the text. */
const Content = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: inherit;
  gap: ${fitPx(2)};
  max-width: 100%;
  & > span {
    transition: color 0.2s;
  }
`;

/** The bar: --edge-at is its distance from the edge it sits on, --edge-inset its inset from each end. */
const Bar = styled.div`
  position: absolute;
  border-radius: calc(var(--edge-w) / 2);
  background: var(--unlit-color, var(--theme-frame));
  transition: background 0.2s, box-shadow 0.2s;
  &[data-edge="left"],
  &[data-edge="right"] {
    top: var(--edge-inset);
    bottom: var(--edge-inset);
    width: var(--edge-w);
  }
  &[data-edge="top"],
  &[data-edge="bottom"] {
    left: var(--edge-inset);
    right: var(--edge-inset);
    height: var(--edge-w);
  }
  &[data-edge="left"] {
    left: var(--edge-at);
  }
  &[data-edge="right"] {
    right: var(--edge-at);
  }
  &[data-edge="top"] {
    top: var(--edge-at);
  }
  &[data-edge="bottom"] {
    bottom: var(--edge-at);
  }
  [data-lit="true"] & {
    background: var(--widget-color);
    box-shadow: ${glow(10)};
  }
`;

/** The bar's placement as CSS variables. */
function barVars(w: Pick<EdgeLamp, "edgeLength" | "edgeWidth">): CSSProperties {
  const width = w.edgeWidth ?? DEFAULT_WIDTH;
  const vars: Record<string, string> = { "--edge-w": `${width}px` };
  if (w.edgeLength === "content") {
    vars["--edge-at"] = `${-(width + EDGE_GAP)}px`;
    vars["--edge-inset"] = "0px";
  } else {
    vars["--edge-at"] = `${EDGE_GAP}px`;
    const length = typeof w.edgeLength === "number" ? Math.min(100, Math.max(5, w.edgeLength)) : CELL_LENGTH;
    vars["--edge-inset"] = `${(100 - length) / 2}%`;
  }
  return vars;
}

function EdgeLampView({ widget, resolved }: RendererProps<EdgeLamp, LampResolved>) {
  const edge = widget.edge ?? "left";
  const bar = <Bar data-edge={edge} />;
  const onText = widget.edgeLength === "content";
  return (
    <EdgeBody alignTo={TEXT_ALIGN[edge]} data-lit={resolved.lit} data-unlit-color={resolved.unlitColor !== undefined} data-edge={edge} style={{ ...barVars(widget), ...lampVars(resolved) }}>
      {!onText && bar}
      <Content>
        <Main>{resolved.label}</Main>
        {resolved.sublabel && <Sub>{resolved.sublabel}</Sub>}
        {onText && bar}
      </Content>
    </EdgeBody>
  );
}

/** A bar on one edge that lights, the label beside it. */
export const edgeLampKind = defineKind<EdgeLamp, LampResolved>({
  kind: "edge-lamp",
  label: "Edge lamp",
  hint: "A lit bar beside a label",
  group: "readouts",
  text: "sans",
  size: { w: 2, h: 1 },
  required: { label: "" },
  create: () => ({ label: "LAMP" }),
  name: (w) => w.label,
  resolve: (w, ctx, o) => resolveLamp(w, ctx, o),
  states: LAMP_STATES,
  stateLabels: LAMP_STATE_LABELS,
  Renderer: EdgeLampView,
});
