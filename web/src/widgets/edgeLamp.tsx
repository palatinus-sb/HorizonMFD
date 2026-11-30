import styled from "@emotion/styled";
import type { CSSProperties } from "react";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { EdgeLamp, EdgeSide, TextAlign } from "../layout/types";
import { NumberField, PanelSection, Row, SelectField, type Option } from "../editor/controls";
import { ColorRow, ConditionSection, TemplateHint, TemplateRow } from "../editor/fields";
import { Body, Main, Sub } from "./parts";
import { base, defineKind, litBy, type EditorProps, type RendererProps, type Resolved } from "./kind";

export interface LampResolved extends Resolved {
  lit: boolean;
  label?: string;
  sublabel?: string;
}

/** A lamp's glow in its color (the cell's --widget-color). */
export const glow = (px: number) => `0 0 ${px}px color-mix(in srgb, var(--widget-color) 70%, transparent)`;

/** The lamp color when a lamp doesn't set one. */
export const LAMP_COLOR = themeRef("active");

const DEFAULT_WIDTH = 4;
/** The bar's distance from the cell's edge, and from the text when it follows the text. */
const EDGE_GAP = 6;
/** The bar's inset from each end when it follows the cell, as before sides and lengths could be chosen. */
const CELL_INSET = 14;

const TEXT_ALIGN: Record<EdgeSide, TextAlign> = { left: "left", right: "right", top: "center", bottom: "center" };

const SIDES: Option<EdgeSide>[] = [
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
];

type LengthMode = "cell" | "content" | "custom";

const LENGTHS: Option<LengthMode>[] = [
  { value: "cell", label: "Follow the cell" },
  { value: "content", label: "Follow the text" },
  { value: "custom", label: "Percent of the side" },
];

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
    color: var(--theme-muted);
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
  gap: 2px;
  max-width: 100%;
  & > span {
    transition: color 0.2s;
  }
`;

/** The bar: --edge-at is its distance from the edge it sits on, --edge-inset its inset from each end. */
const Bar = styled.div`
  position: absolute;
  border-radius: calc(var(--edge-w) / 2);
  background: var(--theme-frame);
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
    const length = typeof w.edgeLength === "number" ? Math.min(100, Math.max(5, w.edgeLength)) : 100 - 2 * CELL_INSET;
    vars["--edge-inset"] = `${(100 - length) / 2}%`;
  }
  return vars as CSSProperties;
}

function EdgeLampView({ widget, resolved }: RendererProps<EdgeLamp, LampResolved>) {
  const edge = widget.edge ?? "left";
  const bar = <Bar data-edge={edge} />;
  const onText = widget.edgeLength === "content";
  return (
    <EdgeBody alignTo={TEXT_ALIGN[edge]} data-lit={resolved.lit} data-edge={edge} style={barVars(widget)}>
      {!onText && bar}
      <Content>
        <Main>{resolved.label}</Main>
        {resolved.sublabel && <Sub>{resolved.sublabel}</Sub>}
        {onText && bar}
      </Content>
    </EdgeBody>
  );
}

/** The "Lit when" section every lamp has. */
export function LitSection({ value, onChange, ctx, hint }: { value: EdgeLamp["lit"]; onChange: (lit: EdgeLamp["lit"]) => void; ctx: EditorProps<EdgeLamp>["ctx"]; hint?: string }) {
  return <ConditionSection title="Lit when" hint={hint} value={value} onChange={onChange} ctx={ctx} emptyText="Never lit. Choose a field to light it when…" />;
}

function EdgeSection({ widget, onPatch }: Pick<EditorProps<EdgeLamp>, "widget" | "onPatch">) {
  const mode: LengthMode = widget.edgeLength === undefined ? "cell" : widget.edgeLength === "content" ? "content" : "custom";
  const onSide = (edge: EdgeSide) => onPatch({ edge: edge === "left" ? undefined : edge }, "edge");
  const onMode = (next: LengthMode) => onPatch({ edgeLength: next === "cell" ? undefined : next === "content" ? "content" : 100 - 2 * CELL_INSET }, "edgeLength");
  const onPercent = (n: number | undefined) => onPatch({ edgeLength: n ?? 100 - 2 * CELL_INSET }, "edgeLength");
  const onWidth = (n: number | undefined) => onPatch({ edgeWidth: n === DEFAULT_WIDTH ? undefined : n }, "edgeWidth");
  return (
    <PanelSection>
      <h3>Bar</h3>
      <Row label="Side">{(id) => <SelectField id={id} value={widget.edge ?? "left"} options={SIDES} onChange={onSide} />}</Row>
      <Row label="Length">{(id) => <SelectField id={id} value={mode} options={LENGTHS} onChange={onMode} />}</Row>
      {typeof widget.edgeLength === "number" && <Row label="Percent">{(id) => <NumberField id={id} value={widget.edgeLength as number} onChange={onPercent} min={5} max={100} integer />}</Row>}
      <Row label="Thickness">{(id) => <NumberField id={id} value={widget.edgeWidth} onChange={onWidth} min={1} max={16} integer placeholder={`${DEFAULT_WIDTH} px`} />}</Row>
    </PanelSection>
  );
}

function EdgeLampLook({ widget, ctx, theme, onPatch }: EditorProps<EdgeLamp>) {
  return (
    <>
      <PanelSection>
        <h3>Edge lamp</h3>
        <TemplateRow label="Label" value={widget.label} onChange={(label) => onPatch({ label: label ?? "" }, "label")} placeholder="e.g. GEAR" ctx={ctx} />
        <TemplateRow label="Second line" value={widget.sublabel} onChange={(sublabel) => onPatch({ sublabel }, "sublabel")} placeholder="e.g. DOWN" ctx={ctx} />
        <TemplateHint />
        <ColorRow label="Lamp" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Active" defaultColor={LAMP_COLOR} />
      </PanelSection>
      <EdgeSection widget={widget} onPatch={onPatch} />
    </>
  );
}

function EdgeLampData({ widget, ctx, onPatch }: EditorProps<EdgeLamp>) {
  return <LitSection value={widget.lit} onChange={(lit) => onPatch({ lit }, "lit")} ctx={ctx} />;
}

/** A bar on one edge that lights, the label beside it. */
export const edgeLampKind = defineKind<EdgeLamp, LampResolved>({
  kind: "edge-lamp",
  label: "Edge lamp",
  hint: "A lit bar beside a label",
  group: "readouts",
  text: "sans",
  size: { w: 2, h: 1 },
  create: () => ({ label: "LAMP" }),
  name: (w) => w.label,
  resolve: (w, ctx, o) => ({
    ...base("idle", o, { color: w.color ?? LAMP_COLOR }),
    lit: litBy(w.lit, ctx),
    label: renderTemplate(w.label, ctx),
    sublabel: w.sublabel === undefined ? undefined : renderTemplate(w.sublabel, ctx),
  }),
  Renderer: EdgeLampView,
  LookEditor: EdgeLampLook,
  DataEditor: EdgeLampData,
});
