import { keyframes } from "@emotion/react";
import styled from "@emotion/styled";
import type { ReactNode } from "react";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { ApKey, LitKey, ToggleState, WidgetState } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { CheckField, Hint, PanelSection, Row, SelectField, type Option } from "../editor/controls";
import { ColorRow, PendingField, TemplateHint, TemplateRow, ToggleStateSection } from "../editor/fields";
import { base, CONTROL_STATES, controlState, defineKind, pendingOn, type EditorProps, type RendererProps, type Resolved } from "./kind";

// The physical cockpit keys (docs/physical-button-concepts/, 01–03): a square key in a bezel,
// sized to its cell. Both press keys and, given Active / Processing conditions, show the in-game
// state like the touch button; held sinks the key.

const STANDBY = themeRef("standby");
const PROCESSING = themeRef("processing");

interface KeyResolved extends Resolved {
  label: string;
  sublabel?: string;
}

/** A key's state and its look for that state (label overrides, color, animation). */
function keyState(w: LitKey | ApKey, ctx: ValueContext, o: Parameters<typeof controlState>[3]): { state: WidgetState; look?: ToggleState } {
  const state = controlState(w.processing?.when, w.active?.when, ctx, o);
  return { state, look: state === "active" ? w.active : state === "processing" ? w.processing : undefined };
}

function keyText(w: LitKey | ApKey, look: ToggleState | undefined, ctx: ValueContext) {
  const sublabel = look?.sublabel ?? ("sublabel" in w ? w.sublabel : undefined);
  return { label: renderTemplate(look?.label ?? w.label, ctx), sublabel: sublabel === undefined ? undefined : renderTemplate(sublabel, ctx) };
}

// ---------- The key: bezel and cap ----------

/** Fits the key in its cell: --k is the key's side. */
const Fit = styled.div`
  position: absolute;
  inset: 3px;
  display: grid;
  place-items: center;
  container-type: size;
`;

const Bezel = styled.div`
  --k: min(100cqw, 100cqh);
  position: relative;
  box-sizing: border-box;
  width: var(--k);
  height: var(--k);
  padding: calc(var(--k) * 0.06);
  border-radius: calc(var(--k) * 0.07);
  background: linear-gradient(180deg, #2a2e33, #15171a);
  box-shadow: 0 0 0 1px #050607, 0 calc(var(--k) * 0.045) 0 #050607, 0 calc(var(--k) * 0.08) calc(var(--k) * 0.14) rgb(0 0 0 / 0.6), inset 0 1px 0 rgb(255 255 255 / 0.1);
  transition: transform 70ms, box-shadow 70ms;

  &[data-held="true"] {
    transform: translateY(calc(var(--k) * 0.035));
    box-shadow: 0 0 0 1px #050607, 0 calc(var(--k) * 0.01) 0 #050607, 0 2px 4px rgb(0 0 0 / 0.6), inset 0 1px 0 rgb(255 255 255 / 0.06);
  }
  /* A press that didn't reach the game (the cell's data-rejected). */
  [data-rejected="true"] & {
    box-shadow: 0 0 0 2px var(--theme-rejected);
  }
`;

const Cap = styled.div`
  position: relative;
  height: 100%;
  border-radius: 3px;
  background: radial-gradient(circle at 50% 30%, #1c1f23, #0c0d0f);
  box-shadow: inset 0 2px 4px rgb(0 0 0 / 0.8);
`;

function Key({ held, children }: { held: boolean; children: ReactNode }) {
  return (
    <Fit>
      <Bezel data-held={held}>
        <Cap>{children}</Cap>
      </Bezel>
    </Fit>
  );
}

const LegendText = styled.span`
  font-weight: 700;
  font-stretch: 85%;
  letter-spacing: 0.04em;
  line-height: 1.05;
  text-align: center;
  text-transform: uppercase;
  white-space: nowrap;
`;

// ---------- 01/02 Lit-frame key ----------

const pulse = keyframes`
  50% {
    border-color: color-mix(in srgb, var(--widget-color) 40%, #1a1012);
    box-shadow: none;
  }
`;
const legendBlink = keyframes`
  50% {
    color: #5b6066;
    text-shadow: none;
  }
`;

/** The glowing frame just inside the bezel, and the legend in it. */
const Frame = styled.div`
  position: absolute;
  inset: calc(var(--k) * 0.036);
  display: grid;
  place-content: center;
  border: max(2px, calc(var(--k) * 0.036)) solid color-mix(in srgb, var(--widget-color) 40%, #1a1012);
  border-radius: 2px;
  transition: border-color 0.12s, box-shadow 0.12s;

  &[data-on="true"] {
    border-color: color-mix(in srgb, var(--widget-color) 85%, white);
    box-shadow: 0 0 calc(var(--k) * 0.1) var(--widget-color), inset 0 0 calc(var(--k) * 0.1) color-mix(in srgb, var(--widget-color) 60%, transparent);
  }
  &[data-on="true"][data-state="processing"]:not([data-lit-legend="true"]) {
    animation: ${pulse} 0.9s ease-in-out infinite;
  }
  & > span {
    font-size: calc(var(--k) * 0.17 * var(--text-scale, 1));
    color: #f2f4f6;
    transition: color 0.12s, text-shadow 0.12s;
  }
  /* The lit legend: dim until the key is on, then in the state's color. */
  &[data-lit-legend="true"] > span {
    color: #5b6066;
  }
  &[data-lit-legend="true"][data-on="true"] > span {
    color: color-mix(in srgb, var(--widget-color) 40%, white);
    text-shadow: 0 0 calc(var(--k) * 0.1) var(--widget-color);
  }
  &[data-lit-legend="true"][data-state="processing"] > span {
    animation: ${legendBlink} 0.5s steps(1) infinite;
  }
`;

function LitKeyView({ resolved, pressed }: RendererProps<LitKey, KeyResolved & { litLegend: boolean }>) {
  const held = pressed || resolved.state === "pressed";
  return (
    <Key held={held}>
      <Frame data-on={resolved.state !== "idle"} data-state={resolved.state} data-lit-legend={resolved.litLegend}>
        <LegendText>
          {resolved.label}
          {resolved.sublabel && (
            <>
              <br />
              {resolved.sublabel}
            </>
          )}
        </LegendText>
      </Frame>
    </Key>
  );
}

/** Active / Processing / Pending, as on the touch button. */
function StateSections<W extends LitKey | ApKey>({ widget, ctx, theme, onPatch, activeDefault }: EditorProps<W> & { activeDefault: { label: string; color: string } }) {
  const sublabel = widget.kind === "lit-key";
  const patch = onPatch as (p: Partial<LitKey | ApKey>, field: string) => void;
  return (
    <>
      <ToggleStateSection
        title="Active"
        hint="Optional: shows an in-game state, e.g. the shields up."
        state={widget.active}
        defaultLabel={activeDefault.label}
        defaultColor={activeDefault.color}
        ctx={ctx}
        theme={theme}
        onChange={(active, field) => patch({ active }, `active.${field}`)}
        sublabel={sublabel}
      />
      <ToggleStateSection
        title="Processing"
        hint="Checked first, e.g. the quantum drive spooling."
        state={widget.processing}
        defaultLabel="Processing"
        defaultColor={PROCESSING}
        ctx={ctx}
        theme={theme}
        onChange={(processing, field) => patch({ processing }, `processing.${field}`)}
        sublabel={sublabel}
      />
      <PendingField value={widget.pendingTimeoutMs} onChange={(pendingTimeoutMs) => patch({ pendingTimeoutMs }, "pendingTimeoutMs")} />
    </>
  );
}

function LitKeyEditor(props: EditorProps<LitKey>) {
  const { widget, ctx, theme, onPatch } = props;
  return (
    <>
      <PanelSection>
        <h3>Lit-frame key</h3>
        <TemplateRow label="Legend" value={widget.label} onChange={(label) => onPatch({ label: label ?? "" }, "label")} placeholder="e.g. PING" ctx={ctx} maxLength={12} />
        <TemplateRow label="Second line" value={widget.sublabel} onChange={(sublabel) => onPatch({ sublabel }, "sublabel")} placeholder="optional, e.g. SIL" ctx={ctx} maxLength={12} />
        <TemplateHint />
        <CheckField checked={widget.litLegend ?? false} onChange={(on) => onPatch({ litLegend: on || undefined }, "litLegend")} label="Lit legend (glows in the state's color instead of white paint)" />
        <ColorRow label="Frame" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Standby" defaultColor={STANDBY} />
        <Hint>The frame is dim in standby and glows while held, active or processing.</Hint>
      </PanelSection>
      <StateSections {...props} activeDefault={{ label: "As the frame", color: widget.color ?? STANDBY }} />
    </>
  );
}

/** A square key with a glowing frame inside the cap: dim in standby, lit when held, active or processing. */
export const litKeyKind = defineKind<LitKey, KeyResolved & { litLegend: boolean }>({
  kind: "lit-key",
  label: "Lit-frame key",
  hint: "Cockpit key with a glowing frame",
  group: "controls",
  text: "sans",
  size: { w: 1, h: 1 },
  create: () => ({ label: "PING" }),
  name: (w) => w.label,
  resolve: (w, ctx, o) => {
    const { state, look } = keyState(w, ctx, o);
    const color = look?.color ?? (state === "processing" ? PROCESSING : (w.color ?? STANDBY));
    return { ...base(state, o, { color, animation: look?.animation ?? "none" }), ...keyText(w, look, ctx), litLegend: w.litLegend ?? false };
  },
  Renderer: LitKeyView,
  Editor: LitKeyEditor,
  states: CONTROL_STATES,
  control: true,
  pending: pendingOn<LitKey>((w) => [w.processing?.when, w.active?.when], (w) => w.pendingTimeoutMs),
});

// ---------- 03 Autopilot key ----------

const lightBlink = keyframes`
  50% {
    background: var(--light-off);
    box-shadow: none;
    filter: none;
  }
`;

const ApLegend = styled(LegendText)`
  position: absolute;
  left: 0;
  right: 0;
  top: 24%;
  font-size: calc(var(--k) * 0.17 * var(--text-scale, 1));
  color: #f2f4f6;
`;

/** The light under the legend: LED cells or a rounded bar, dark when off. */
const Light = styled.span`
  /* Dark, with a hint of its color (like the lit-frame key's dim frame). */
  --light-off: color-mix(in srgb, var(--widget-color) 16%, #0c0e0d);
  position: absolute;
  top: 62%;
  transition: background 0.1s, box-shadow 0.1s, filter 0.1s;

  &[data-light="checker"] {
    left: 22%;
    right: 22%;
    height: calc(var(--k) * 0.095);
    background: var(--light-off);
    mask: repeating-conic-gradient(#000 0 25%, transparent 0 50%) 0 0 / calc(var(--k) * 0.048) calc(var(--k) * 0.048);
    -webkit-mask: repeating-conic-gradient(#000 0 25%, transparent 0 50%) 0 0 / calc(var(--k) * 0.048) calc(var(--k) * 0.048);
  }
  &[data-light="checker"][data-on="true"] {
    background: color-mix(in srgb, var(--widget-color) 85%, white);
    filter: drop-shadow(0 0 3px color-mix(in srgb, var(--widget-color) 80%, transparent));
  }
  &[data-light="solid"] {
    left: 30%;
    right: 30%;
    height: calc(var(--k) * 0.07);
    margin-top: 1px;
    border-radius: 999px;
    background: var(--light-off);
  }
  &[data-light="solid"][data-on="true"] {
    background: color-mix(in srgb, var(--widget-color) 60%, #fff);
    box-shadow: 0 0 calc(var(--k) * 0.07) var(--widget-color);
  }
  &[data-on="true"][data-state="processing"] {
    animation: ${lightBlink} 0.5s steps(1) infinite;
  }
`;

function ApKeyView({ widget, resolved, pressed }: RendererProps<ApKey, KeyResolved>) {
  const held = pressed || resolved.state === "pressed";
  const on = resolved.state === "active" || resolved.state === "processing";
  return (
    <Key held={held}>
      <ApLegend>{resolved.label}</ApLegend>
      <Light data-light={widget.light ?? "checker"} data-on={on} data-state={resolved.state} />
    </Key>
  );
}

const LIGHTS: Option<NonNullable<ApKey["light"]>>[] = [
  { value: "checker", label: "LED cells (checkered)" },
  { value: "solid", label: "Solid bar" },
];

function ApKeyEditor(props: EditorProps<ApKey>) {
  const { widget, ctx, theme, onPatch } = props;
  return (
    <>
      <PanelSection>
        <h3>Autopilot key</h3>
        <TemplateRow label="Legend" value={widget.label} onChange={(label) => onPatch({ label: label ?? "" }, "label")} placeholder="e.g. CMD" ctx={ctx} maxLength={8} />
        <TemplateHint />
        <Row label="Light">{(id) => <SelectField id={id} value={widget.light ?? "checker"} options={LIGHTS} onChange={(light) => onPatch({ light: light === "checker" ? undefined : light }, "light")} />}</Row>
        <ColorRow label="Light color" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Standby" defaultColor={STANDBY} />
        <Hint>The light is dark until the key is active; give it an Active condition below.</Hint>
      </PanelSection>
      <StateSections {...props} activeDefault={{ label: "As the light", color: widget.color ?? STANDBY }} />
    </>
  );
}

/** A square key after an airliner's autopilot panel: the legend, and a light under it that shows the in-game state. */
export const apKeyKind = defineKind<ApKey, KeyResolved>({
  kind: "ap-key",
  label: "Autopilot key",
  hint: "Cockpit key with a state light",
  group: "controls",
  text: "sans",
  size: { w: 1, h: 1 },
  create: () => ({ label: "CMD" }),
  name: (w) => w.label,
  resolve: (w, ctx, o) => {
    const { state, look } = keyState(w, ctx, o);
    const color = look?.color ?? (state === "processing" ? PROCESSING : (w.color ?? STANDBY));
    return { ...base(state, o, { color, animation: look?.animation ?? "none" }), ...keyText(w, look, ctx) };
  },
  Renderer: ApKeyView,
  Editor: ApKeyEditor,
  states: CONTROL_STATES,
  control: true,
  pending: pendingOn<ApKey>((w) => [w.processing?.when, w.active?.when], (w) => w.pendingTimeoutMs),
});
