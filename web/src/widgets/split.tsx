import { keyframes } from "@emotion/react";
import styled from "@emotion/styled";
import type { CSSProperties } from "react";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { Condition, Legend, SplitButton } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { Hint, PanelSection } from "../editor/controls";
import { LegendDataSection, LegendLookSection } from "../editor/fields";
import { base, defineKind, litBy, PUSH_STATES, signatureOf, type EditorProps, type PendingPress, type RendererProps, type Resolved } from "./kind";
import { KeyBezel, KeyCap, KeyFit } from "./parts";

// The split-legend pushbutton, after the airliner overhead panel: the physical keys' bezel around a
// dark lens with two legends that light on their own. Held, the key sinks and the lens dims.

export const LEGEND_DEFAULTS = { top: themeRef("processing"), bottom: themeRef("standby") } as const;

export interface LegendShown {
  text: string;
  color: string;
  lit: boolean;
  blink: boolean;
}

interface SplitResolved extends Resolved {
  top: LegendShown;
  bottom: LegendShown;
}

type Half = "top" | "bottom";
const HALVES: readonly Half[] = ["top", "bottom"];

/** What a legend's pending window watches: its own conditions. */
const legendSignature = (legend: Legend, ctx: ValueContext) => signatureOf([legend.litWhen, legend.blinkWhen], ctx);

/** The pending signature of the whole button: each legend's, in order. */
const buttonSignature = (w: SplitButton, ctx: ValueContext) => HALVES.map((h) => legendSignature(w[h], ctx)).join("|");

/** Whether a legend still blinks for a press: within its time and its conditions unchanged since. */
function legendPending(legend: Legend, half: Half, pending: PendingPress | undefined, ctx: ValueContext): boolean {
  if (!pending || !legend.pendingMs) return false;
  const atPress = pending.signature.split("|")[HALVES.indexOf(half)];
  return ctx.now < pending.at + legend.pendingMs && legendSignature(legend, ctx) === atPress;
}

/**
 * A legend as shown, on its own: lit while held (if asked), blinking for a press or while
 * `blinkWhen` matches, steady while `litWhen` matches, else dark. With `pendingSteady`, a press
 * lights it without blinking.
 */
export function legendShown(legend: Legend, half: Half, held: boolean, pending: PendingPress | undefined, ctx: ValueContext): LegendShown {
  const shown = { text: renderTemplate(legend.text, ctx, undefined, true), color: legend.color ?? LEGEND_DEFAULTS[half] };
  if (held && legend.litWhileHeld) return { ...shown, lit: true, blink: false };
  if (litBy(legend.blinkWhen, ctx)) return { ...shown, lit: true, blink: true };
  if (legendPending(legend, half, pending, ctx)) return { ...shown, lit: true, blink: !legend.pendingSteady };
  return { ...shown, lit: litBy(legend.litWhen, ctx), blink: false };
}

const UNLIT = "color-mix(in srgb, var(--c) 14%, #1e2022)";
const LIT = "color-mix(in srgb, var(--c) 80%, white)";

const blink = keyframes`
  50% {
    color: ${UNLIT};
    text-shadow: none;
  }
`;

/** The lens on the key's face: two legends over each other. */
const Lens = styled(KeyCap)`
  display: grid;
  grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
  overflow: hidden;
  background: #0b0c0d;
  box-shadow: inset 0 2px 5px rgb(0 0 0 / 0.85);
  transition: filter 60ms;

  [data-held="true"] > & {
    filter: brightness(0.8);
  }
`;

const LegendText = styled.span`
  display: grid;
  place-items: center;
  min-height: 0;
  overflow: hidden;
  padding: 0 4px;
  color: ${UNLIT};
  /* Shrinks with a small key (like the physical keys' labels), never past its full size. */
  font-size: calc(min(15px, var(--k) * 0.15) * var(--text-scale, 1));
  font-weight: 700;
  font-stretch: 80%;
  letter-spacing: 0.06em;
  line-height: 1;
  text-align: center;
  white-space: nowrap;
  transition: color 0.12s, text-shadow 0.12s;

  & + & {
    border-top: 1px solid #000;
  }
  &[data-lit="true"] {
    color: ${LIT};
    text-shadow: 0 0 6px var(--c);
  }
  &[data-blink="true"] {
    animation: ${blink} 0.9s steps(1) infinite;
  }
  /* A boxed legend: a rectangle filling the half, inset evenly by its margin alone, lit with the text (its color follows the text's). */
  &[data-boxed="true"] {
    padding: 0;
  }
  & > span {
    display: grid;
    place-items: center;
    align-self: stretch;
    justify-self: stretch;
    min-width: 0;
    min-height: 0;
    margin: max(2px, calc(var(--k) * 0.05));
    overflow: hidden;
    box-sizing: border-box;
    padding: 0 0.3em;
    border: max(1.5px, calc(var(--k) * 0.016)) solid currentColor;
    border-radius: 2px;
    transition: box-shadow 0.12s;
  }
  &[data-lit="true"] > span {
    box-shadow: 0 0 6px var(--c), inset 0 0 4px color-mix(in srgb, var(--c) 50%, transparent);
  }
`;

function LegendView({ legend, boxed }: { legend: LegendShown; boxed: boolean }) {
  return (
    <LegendText data-lit={legend.lit} data-blink={legend.blink} data-boxed={boxed || undefined} style={{ "--c": legend.color } as CSSProperties}>
      {boxed ? <span>{legend.text}</span> : legend.text}
    </LegendText>
  );
}

function SplitView({ widget, resolved, pressed }: RendererProps<SplitButton, SplitResolved>) {
  return (
    <KeyFit>
      <KeyBezel data-fill="true" data-held={pressed || resolved.state === "pressed"}>
        <Lens>
          <LegendView legend={resolved.top} boxed={widget.top.boxed ?? false} />
          <LegendView legend={resolved.bottom} boxed={widget.bottom.boxed ?? false} />
        </Lens>
      </KeyBezel>
    </KeyFit>
  );
}

function SplitButtonLook({ widget, ctx, theme, onPatch }: EditorProps<SplitButton>) {
  return (
    <>
      <PanelSection>
        <h3>Split-legend button</h3>
        <Hint>Two legends, each a lamp of its own; when each lights or blinks is in the Data tab.</Hint>
      </PanelSection>
      <LegendLookSection title="Upper legend" legend={widget.top} defaultLabel="Processing" defaultColor={LEGEND_DEFAULTS.top} ctx={ctx} theme={theme} onChange={(top, field) => onPatch({ top }, `top.${field}`)} />
      <LegendLookSection title="Lower legend" legend={widget.bottom} defaultLabel="Standby" defaultColor={LEGEND_DEFAULTS.bottom} ctx={ctx} theme={theme} onChange={(bottom, field) => onPatch({ bottom }, `bottom.${field}`)} boxable />
    </>
  );
}

function SplitButtonData({ widget, ctx, onPatch }: EditorProps<SplitButton>) {
  return (
    <>
      <PanelSection>
        <Hint>Each legend lights while held (if asked), blinks for a while after a press or by a condition, or shines by a condition.</Hint>
      </PanelSection>
      <LegendDataSection title="Upper legend" legend={widget.top} ctx={ctx} onChange={(top, field) => onPatch({ top }, `top.${field}`)} />
      <LegendDataSection title="Lower legend" legend={widget.bottom} ctx={ctx} onChange={(bottom, field) => onPatch({ bottom }, `bottom.${field}`)} />
    </>
  );
}

// ---------- Older shape ----------

interface OldLegend extends Legend {
  when?: Condition;
  blink?: boolean;
}

/** A legend from before the halves were separate lamps: `when` (+ `blink`) and button-wide defaults. */
function upgradeLegend(old: OldLegend, defaultLit: Condition | undefined, defaultBlink: Condition | undefined, heldByDefault: boolean): Legend {
  const { when, blink, ...legend } = old;
  if (when) return blink ? { ...legend, blinkWhen: when } : { ...legend, litWhen: when };
  const next: Legend = { ...legend };
  if (defaultLit) next.litWhen = defaultLit;
  if (defaultBlink) next.blinkWhen = defaultBlink;
  if (heldByDefault) next.litWhileHeld = true;
  return next;
}

/** The button-wide steady flag from before each legend had its own: onto both legends. */
function upgradeSteady(raw: Record<string, unknown>): Record<string, unknown> {
  if (!("steadyProcessing" in raw)) return raw;
  const { steadyProcessing, ...rest } = raw;
  if (!steadyProcessing) return rest;
  const steady = (legend: unknown) => ({ ...(legend as Legend), pendingSteady: true });
  return { ...rest, top: steady(rest.top), bottom: steady(rest.bottom) };
}

function upgrade(raw: Record<string, unknown>): Record<string, unknown> {
  return upgradeSteady(upgradeLegends(raw));
}

function upgradeLegends(raw: Record<string, unknown>): Record<string, unknown> {
  if (!("activeWhen" in raw || "processingWhen" in raw || "pendingTimeoutMs" in raw || HALVES.some((h) => raw[h] && typeof raw[h] === "object" && ("when" in (raw[h] as object) || "blink" in (raw[h] as object))))) return raw;
  const { activeWhen, processingWhen, pendingTimeoutMs, top, bottom, ...rest } = raw as Record<string, unknown> & { activeWhen?: Condition; processingWhen?: Condition; pendingTimeoutMs?: number; top?: OldLegend; bottom?: OldLegend };
  const upper = upgradeLegend(top ?? { text: "" }, undefined, processingWhen, false);
  if (pendingTimeoutMs && top && !top.when) upper.pendingMs = pendingTimeoutMs;
  return { ...rest, top: upper, bottom: upgradeLegend(bottom ?? { text: "" }, activeWhen, undefined, true) };
}

/** A cockpit pushbutton with two legends, each a lamp of its own. */
export const splitButtonKind = defineKind<SplitButton, SplitResolved>({
  kind: "split-button",
  label: "Split-legend button",
  hint: "Cockpit pushbutton with two lit legends",
  group: "controls",
  text: "sans",
  size: { w: 1, h: 1 },
  required: { top: { text: "" }, bottom: { text: "" } },
  create: () => ({ top: { text: "FAULT" }, bottom: { text: "ON", litWhileHeld: true } }),
  name: (w) => w.bottom.text || w.top.text,
  resolve: (w, ctx, o) => {
    const state = o.forced === "pressed" || (!o.forced && o.pressed) ? "pressed" : "idle";
    const held = state === "pressed";
    return {
      ...base(state, o),
      top: legendShown(w.top, "top", held, o.pending, ctx),
      bottom: legendShown(w.bottom, "bottom", held, o.pending, ctx),
    };
  },
  Renderer: SplitView,
  LookEditor: SplitButtonLook,
  DataEditor: SplitButtonData,
  states: PUSH_STATES,
  control: true,
  pending: {
    start: (w, ctx) => {
      const ms = Math.max(w.top.pendingMs ?? 0, w.bottom.pendingMs ?? 0);
      return ms > 0 ? { at: ctx.now, until: ctx.now + ms, signature: buttonSignature(w, ctx) } : undefined;
    },
    isOver: (p, w, ctx) => !HALVES.some((h) => legendPending(w[h], h, p, ctx)),
  },
  upgrade,
});
