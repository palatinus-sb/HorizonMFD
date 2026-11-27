import { evaluate, truthy } from "./conditions";
import { formatValue } from "./format";
import { fraction, zoneColor } from "./range";
import { renderTemplate } from "./template";
import { themeRef } from "./theme";
import { statesFor, type Animation, type IconRef, type StateLook, type Widget, type WidgetState, type WidgetStyle } from "./types";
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
  /** The text with placeholders filled, or undefined. */
  text?: string;
  /** The subtitle with placeholders filled, or undefined. */
  subtitle?: string;
  icon?: IconRef;
  style: WidgetStyle;
  animation: Animation;
  /** The binding's formatted value, `—` when missing; undefined without a binding. */
  value?: string;
  /** 0–1 for bindings with a range. */
  fraction?: number;
  /** The zone color for the current value, if any. */
  zoneColor?: string;
  /** Buttons and toggles: the frame color for this state (StateLook.color, or its default). */
  color?: string;
  /** Indicators: the lamp is lit (the binding's value is truthy). */
  lit?: boolean;
  /** Presses are ignored: the widget is in a dimmed group. */
  inert: boolean;
}

export interface ResolveOptions {
  /** Toggles: a press waiting for the game to react. */
  pending?: PendingPress;
  /** The widget's group is dimmed. */
  groupDisabled?: boolean;
  /** Buttons: held down right now. */
  pressed?: boolean;
  /** Shows this state whatever the conditions say: the editor's state preview. Ignored when the type has no such state. */
  forced?: WidgetState;
}

const STATE_ORDER = ["processing", "active"] as const;

/** The results of every toggle state condition, to notice when the game reacted to a press. */
export function stateSignature(widget: Widget, ctx: ValueContext): string {
  const states = widget.states;
  if (!states || widget.type !== "toggle") return "";
  return STATE_ORDER.map((s) => (states[s] ? (evaluate(states[s].when, ctx) ? "1" : "0") : "-")).join("");
}

/** Starts the pending window after a press, or returns undefined when the widget has none (only toggles do). */
export function startPending(widget: Widget, ctx: ValueContext): PendingPress | undefined {
  const timeout = widget.states?.pendingTimeoutMs;
  if (widget.type !== "toggle" || !timeout || timeout <= 0) return undefined;
  return { until: ctx.now + timeout, signature: stateSignature(widget, ctx) };
}

export function isPendingOver(pending: PendingPress, widget: Widget, ctx: ValueContext): boolean {
  return ctx.now >= pending.until || stateSignature(widget, ctx) !== pending.signature;
}

/** Buttons: pressed while held. Toggles: pending → processing → active → idle; the first match wins. Others: idle. */
function pickState(widget: Widget, ctx: ValueContext, { pending, pressed }: ResolveOptions): WidgetState {
  if (widget.type === "button") return pressed ? "pressed" : "idle";
  if (widget.type !== "toggle") return "idle";
  const states = widget.states;
  if (pending && !isPendingOver(pending, widget, ctx)) return "processing";
  if (states?.processing && evaluate(states.processing.when, ctx)) return "processing";
  if (states?.active && evaluate(states.active.when, ctx)) return "active";
  return "idle";
}

function lookFor(widget: Widget, state: WidgetState): StateLook | undefined {
  const states = widget.states;
  if (!states || statesFor(widget.type).length === 0) return undefined;
  return states[state];
}

/** A state's frame color when it doesn't set one. */
export function defaultColor(state: WidgetState): string {
  return themeRef(state === "processing" ? "processing" : "standby");
}

export function resolveWidget(widget: Widget, ctx: ValueContext, options: ResolveOptions = {}): ResolvedWidget {
  const { forced, groupDisabled = false } = options;
  const hasStates = statesFor(widget.type).length > 0;
  const state = forced && statesFor(widget.type).includes(forced) ? forced : pickState(widget, ctx, options);
  const look = lookFor(widget, state);
  const template = look?.text ?? widget.text;
  const subtitle = look?.subtitle ?? widget.subtitle;
  const binding = widget.binding;
  const raw = binding ? readValue(ctx, binding) : undefined;
  const zone = binding ? zoneColor(binding.zones, toNumber(raw?.value)) : undefined;
  // Buttons and toggles draw with the theme and their state's color; only their text size is theirs.
  const fontSize = widget.style?.fontSize;
  const style: WidgetStyle = hasStates ? (fontSize ? { fontSize } : {}) : { ...widget.style };
  return {
    state,
    color: hasStates ? (look?.color ?? defaultColor(state)) : undefined,
    text: template === undefined ? undefined : renderTemplate(template, ctx, binding),
    subtitle: subtitle === undefined ? undefined : renderTemplate(subtitle, ctx, binding),
    icon: look?.icon ?? widget.icon,
    style,
    animation: look?.animation ?? "none",
    value: binding ? formatValue(raw?.value, binding.format) : undefined,
    fraction: binding ? fraction(binding, ctx) : undefined,
    zoneColor: zone,
    lit: widget.type === "indicator" ? truthy(raw?.value) : undefined,
    inert: groupDisabled,
  };
}
