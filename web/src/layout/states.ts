import { evaluate, readsStale } from "./conditions";
import { formatValue } from "./format";
import { fraction, zoneColor } from "./range";
import { renderTemplate } from "./template";
import type { Animation, StateLook, Widget, WidgetState, WidgetStyle } from "./types";
import { readValue, toNumber, type ValueContext } from "./values";

/** A press waiting for the game to react (docs/PLAN.md 2.5.3, "Pending after press"). */
export interface PendingPress {
  /** Epoch ms when it ends regardless. */
  until: number;
  /** {@link stateSignature} at press time: it ends as soon as this changes. */
  signature: string;
}

/** Everything a renderer needs, worked out from the widget and live telemetry. */
export interface ResolvedWidget {
  state: WidgetState;
  /** A value the widget reads is older than its maxAge. */
  stale: boolean;
  /** The text with placeholders filled, or undefined. */
  text?: string;
  icon?: string;
  style: WidgetStyle;
  animation: Animation;
  /** The binding's formatted value, `—` when missing; undefined without a binding. */
  value?: string;
  /** 0–1 for bindings with a range. */
  fraction?: number;
  /** The zone color for the current value, if any. */
  zoneColor?: string;
  /** Presses are ignored (disabled state or disabled group). */
  inert: boolean;
}

const STATE_ORDER = ["disabled", "processing", "active"] as const;

/** The results of every state condition, to notice when the game reacted to a press. */
export function stateSignature(widget: Widget, ctx: ValueContext): string {
  const states = widget.states;
  if (!states) return "";
  return STATE_ORDER.map((s) => (states[s] ? (evaluate(states[s].when, ctx) ? "1" : "0") : "-")).join("");
}

/** Starts the pending window after a press, or returns undefined when the widget has none. */
export function startPending(widget: Widget, ctx: ValueContext): PendingPress | undefined {
  const timeout = widget.states?.pendingTimeoutMs;
  if (!timeout || timeout <= 0) return undefined;
  return { until: ctx.now + timeout, signature: stateSignature(widget, ctx) };
}

export function isPendingOver(pending: PendingPress, widget: Widget, ctx: ValueContext): boolean {
  return ctx.now >= pending.until || stateSignature(widget, ctx) !== pending.signature;
}

/** Picks the state: disabled → processing → active → idle; the first match wins. */
function pickState(widget: Widget, ctx: ValueContext, pending: PendingPress | undefined, groupDisabled: boolean): WidgetState {
  const states = widget.states;
  if (groupDisabled || (states?.disabled && evaluate(states.disabled.when, ctx))) return "disabled";
  if (pending && !isPendingOver(pending, widget, ctx)) return "processing";
  if (states?.processing && evaluate(states.processing.when, ctx)) return "processing";
  if (states?.active && evaluate(states.active.when, ctx)) return "active";
  return "idle";
}

function lookFor(widget: Widget, state: WidgetState): StateLook | undefined {
  const states = widget.states;
  if (!states) return undefined;
  return state === "idle" ? states.idle : states[state];
}

function isStale(widget: Widget, ctx: ValueContext): boolean {
  if (widget.binding && readValue(ctx, widget.binding).stale) return true;
  const states = widget.states;
  if (!states) return false;
  return STATE_ORDER.some((s) => states[s] !== undefined && readsStale(states[s].when, ctx));
}

export function resolveWidget(
  widget: Widget,
  ctx: ValueContext,
  pending?: PendingPress,
  groupDisabled = false,
): ResolvedWidget {
  const state = pickState(widget, ctx, pending, groupDisabled);
  const look = lookFor(widget, state);
  const template = look?.text ?? widget.text;
  const binding = widget.binding;
  const raw = binding ? readValue(ctx, binding) : undefined;
  const color = binding ? zoneColor(binding.zones, toNumber(raw?.value)) : undefined;
  const style: WidgetStyle = { ...widget.style, ...look?.style };
  return {
    state,
    stale: isStale(widget, ctx),
    text: template === undefined ? undefined : renderTemplate(template, ctx, binding),
    icon: look?.icon ?? widget.icon,
    style,
    animation: look?.animation ?? "none",
    value: binding ? formatValue(raw?.value, binding.format) : undefined,
    fraction: binding ? fraction(binding, ctx) : undefined,
    zoneColor: color,
    inert: state === "disabled",
  };
}
