import { keyframes } from "@emotion/react";
import styled from "@emotion/styled";
import type { CSSProperties } from "react";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { Condition, Legend, SplitButton } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { Hint, PanelSection } from "../editor/controls";
import { LegendSection } from "../editor/fields";
import { base, defineKind, litBy, PUSH_STATES, signatureOf, type EditorProps, type PendingPress, type RendererProps, type Resolved } from "./kind";

// The split-legend pushbutton, after the airliner overhead panel: a raised cap around a dark lens
// with two legends that light on their own. Held, the cap sinks and the lens dims.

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
 * `blinkWhen` matches, steady while `litWhen` matches, else dark.
 */
export function legendShown(legend: Legend, half: Half, held: boolean, pending: PendingPress | undefined, ctx: ValueContext): LegendShown {
  const shown = { text: renderTemplate(legend.text, ctx), color: legend.color ?? LEGEND_DEFAULTS[half] };
  if (held && legend.litWhileHeld) return { ...shown, lit: true, blink: false };
  if (legendPending(legend, half, pending, ctx) || litBy(legend.blinkWhen, ctx)) return { ...shown, lit: true, blink: true };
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

const Cap = styled.div`
  position: absolute;
  inset: 2px 2px 5px;
  box-sizing: border-box;
  padding: 5px;
  border-radius: 5px;
  background: linear-gradient(180deg, #3a3f46, #23272c);
  box-shadow:
    0 0 0 1px #15181b,
    0 3px 0 #15181b,
    0 5px 10px rgb(0 0 0 / 0.5),
    inset 0 1px 0 rgb(255 255 255 / 0.12);
  transition: transform 60ms, box-shadow 60ms;

  &[data-held="true"] {
    transform: translateY(3px);
    box-shadow:
      0 0 0 1px #15181b,
      0 0 0 #15181b,
      0 2px 4px rgb(0 0 0 / 0.5),
      inset 0 1px 0 rgb(255 255 255 / 0.08);
  }
  [data-rejected="true"] > & {
    box-shadow: 0 0 0 2px var(--theme-rejected);
  }
`;

const Lens = styled.div`
  display: grid;
  grid-template-rows: 1fr 1fr;
  height: 100%;
  overflow: hidden;
  border-radius: 2px;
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
  font-size: calc(15px * var(--text-scale, 1));
  font-weight: 700;
  font-stretch: 80%;
  letter-spacing: 0.06em;
  line-height: 1;
  text-align: center;
  text-transform: uppercase;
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
`;

function LegendView({ legend }: { legend: LegendShown }) {
  return (
    <LegendText data-lit={legend.lit} data-blink={legend.blink} style={{ "--c": legend.color } as CSSProperties}>
      {legend.text}
    </LegendText>
  );
}

function SplitView({ resolved, pressed }: RendererProps<SplitButton, SplitResolved>) {
  return (
    <Cap data-held={pressed || resolved.state === "pressed"}>
      <Lens>
        <LegendView legend={resolved.top} />
        <LegendView legend={resolved.bottom} />
      </Lens>
    </Cap>
  );
}

function SplitButtonEditor({ widget, ctx, theme, onPatch }: EditorProps<SplitButton>) {
  return (
    <>
      <PanelSection>
        <h3>Split-legend button</h3>
        <Hint>Two legends, each a lamp of its own: lit while held, blinking for a while after a press or by a condition, or steady by a condition.</Hint>
      </PanelSection>
      <LegendSection title="Upper legend" legend={widget.top} defaultLabel="Processing" defaultColor={LEGEND_DEFAULTS.top} ctx={ctx} theme={theme} onChange={(top, field) => onPatch({ top }, `top.${field}`)} />
      <LegendSection title="Lower legend" legend={widget.bottom} defaultLabel="Standby" defaultColor={LEGEND_DEFAULTS.bottom} ctx={ctx} theme={theme} onChange={(bottom, field) => onPatch({ bottom }, `bottom.${field}`)} />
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

function upgrade(raw: Record<string, unknown>): Record<string, unknown> {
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
  Editor: SplitButtonEditor,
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
