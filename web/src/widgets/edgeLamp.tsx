import styled from "@emotion/styled";
import type { CSSProperties } from "react";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { DataBinding, EdgeLamp, EdgeSide, LampLook, TextAlign } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { NumberField, PanelSection, Row, SelectField, type Option } from "../editor/controls";
import { ColorRow, ConditionSection, TemplateHint, TemplateRow, UnlitLookSection, type UnlitText } from "../editor/fields";
import { withPatch } from "../editor/ops";
import { Body, fitPx, Main, Sub } from "./parts";
import { base, defineKind, LAMP_STATE_LABELS, LAMP_STATES, lampLit, litBy, type EditorProps, type RendererProps, type ResolveOptions, type Resolved } from "./kind";

export interface LampResolved extends Resolved {
  lit: boolean;
  label?: string;
  sublabel?: string;
  /** The unlit look's color, drawn as `--unlit-color` (lampVars). */
  unlitColor?: string;
}

/** What the lamps share: a condition, a lit color, an unlit look and (some of) a label and a second line. */
interface LampFields {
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

/** The "Lit when" section every lamp has. */
export function LitSection({ value, onChange, ctx, hint }: { value: EdgeLamp["lit"]; onChange: (lit: EdgeLamp["lit"]) => void; ctx: EditorProps<EdgeLamp>["ctx"]; hint?: string }) {
  return <ConditionSection title="Lit when" hint={hint} value={value} onChange={onChange} ctx={ctx} emptyText="Never lit. Choose a field to light it when…" />;
}

interface LampUnlitProps {
  widget: Pick<LampFields, "unlit" | "label" | "sublabel">;
  onPatch: (patch: { unlit?: LampLook }, field: string) => void;
  ctx: ValueContext;
  theme?: Record<string, string>;
  /** Whether it has a second line. Default: yes. */
  sublabel?: boolean;
  defaultLabel: string;
  defaultColor: string;
}

/** A lamp's unlit look (Look tab): the lit text unless it's made different, and a color. */
export function LampUnlitSection({ widget, onPatch, ctx, theme, sublabel = true, defaultLabel, defaultColor }: LampUnlitProps) {
  const unlit = widget.unlit;
  const set = (patch: Partial<LampLook>, field: string) => {
    const next = withPatch(unlit ?? {}, patch);
    onPatch({ unlit: Object.keys(next).length > 0 ? next : undefined }, `unlit.${field}`);
  };
  const texts: UnlitText[] = [{ label: "Label", shared: widget.label, value: unlit?.label, onChange: (label) => set({ label }, "label") }];
  if (sublabel) texts.push({ label: "Second line", shared: widget.sublabel, value: unlit?.sublabel, onChange: (s) => set({ sublabel: s }, "sublabel") });
  const onTexts = ([label, second]: (string | undefined)[]) => set(sublabel ? { label, sublabel: second } : { label }, "text");
  return (
    <UnlitLookSection
      texts={texts}
      onTexts={onTexts}
      color={unlit?.color}
      onColor={(color) => set({ color }, "color")}
      onReset={() => onPatch({ unlit: undefined }, "unlit")}
      defaultLabel={defaultLabel}
      defaultColor={defaultColor}
      ctx={ctx}
      theme={theme}
    />
  );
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
        <ColorRow label="Lit color" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Active" defaultColor={LAMP_COLOR} />
      </PanelSection>
      <LampUnlitSection widget={widget} onPatch={onPatch} ctx={ctx} theme={theme} defaultLabel="Group frames" defaultColor={themeRef("frame")} />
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
  required: { label: "" },
  create: () => ({ label: "LAMP" }),
  name: (w) => w.label,
  resolve: (w, ctx, o) => resolveLamp(w, ctx, o),
  states: LAMP_STATES,
  stateLabels: LAMP_STATE_LABELS,
  Renderer: EdgeLampView,
  LookEditor: EdgeLampLook,
  DataEditor: EdgeLampData,
});
