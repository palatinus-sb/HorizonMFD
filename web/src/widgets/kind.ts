import type { ComponentType } from "react";
import { evaluate } from "../layout/conditions";
import { themeRef } from "../layout/theme";
import type { Animation, Condition, InputAction, Widget, WidgetOwn, WidgetState } from "../layout/types";
import type { ValueContext } from "../layout/values";

// What every widget kind provides (one file per kind in this folder, listed in registry.ts), and
// the state logic the buttons and toggles share. Its settings form is in editor/kinds/, so phones,
// which only show layouts, don't download it.

export type KindGroup = "controls" | "readouts" | "status";

/**
 * A press waiting for the game to react: a button shows processing (a split legend blinks) until a
 * condition changes or the time runs out.
 */
export interface PendingPress {
  /** Epoch ms of the press. */
  at: number;
  /** Epoch ms when it ends regardless. */
  until: number;
  /** The watched conditions' results at press time: it ends as soon as they change. */
  signature: string;
  /** Widgets with several controls (a rocker's switches): the one pressed. */
  part?: number;
}

/** How a kind reacts after a press: when a pending window starts and when it's over. */
export interface PendingRules<W extends Widget> {
  start(widget: W, ctx: ValueContext, part?: number): PendingPress | undefined;
  isOver(pending: PendingPress, widget: W, ctx: ValueContext): boolean;
}

/** The pending rules of a button with one in-game state: watches `conditions` for `timeoutMs`. */
export function pendingOn<W extends Widget>(conditions: (w: W) => (Condition | undefined)[], timeoutMs: (w: W) => number | undefined): PendingRules<W> {
  return {
    start: (w, ctx) => {
      const ms = timeoutMs(w);
      return ms && ms > 0 ? { at: ctx.now, until: ctx.now + ms, signature: signatureOf(conditions(w), ctx) } : undefined;
    },
    isOver: (p, w, ctx) => isPendingOver(p, signatureOf(conditions(w), ctx), ctx.now),
  };
}

export interface ResolveOptions {
  /** Buttons with an in-game state: a press waiting for the game to react. */
  pending?: PendingPress;
  /** It is dimmed: by its own condition, or with its group (groups.ts, isWidgetDimmed). */
  dimmed?: boolean;
  /** Buttons: held down right now. */
  pressed?: boolean;
  /** Shows this state whatever the conditions say: the editor's state preview. Ignored when the kind has no such state. */
  forced?: WidgetState;
  /** Widgets with several controls: the one held (with `pressed`). */
  part?: number;
}

/** What every kind works out; each adds its own. */
export interface Resolved {
  state: WidgetState;
  /** Presses are ignored: the widget is dimmed. */
  inert: boolean;
  animation: Animation;
  /** The cell's `--widget-color`: a frame, a lamp or a fill, as the kind draws it. */
  color?: string;
}

export interface RendererProps<W extends Widget, R extends Resolved> {
  widget: W;
  resolved: R;
  /** The finger (or mouse) is down on it. */
  pressed: boolean;
  /** In the viewer, and not dimmed: a widget that isn't a control may take taps of its own, for what it shows. */
  live?: boolean;
}

/**
 * A ready-made widget of a kind (a vital tile for health, the crime stat…). A kind with variants is
 * only added by picking one (the editor's variant picker); the widget is a copy, its own from then
 * on, never linked back to the variant.
 */
export interface KindVariant<W extends Widget> {
  id: string;
  label: string;
  /** One line under the label, e.g. the field it reads. */
  hint?: string;
  /** The heading it is listed under in the picker; variants of a group follow each other. */
  group?: string;
  /** Other text a search finds it by, e.g. the game's name for its action. */
  keywords?: string;
  create(): WidgetOwn<W>;
}

export interface KindDef<W extends Widget, R extends Resolved> {
  kind: W["kind"];
  /** The name in the palette and the side panel, e.g. "Edge lamp". */
  label: string;
  /** One line for the palette. */
  hint: string;
  group: KindGroup;
  /**
   * Kinds that draw text: they take the layout's font (Layout.font) or their own (`font`), and scale
   * their text sizes by `var(--text-scale)`. Mono kinds keep a monospace font unless their own is set.
   */
  text?: "sans" | "mono";
  /** Cells a new one takes. */
  size: { w: number; h: number };
  /** A new one's fields (without a variant: code that adds one without asking, e.g. tests). */
  create(): WidgetOwn<W>;
  /**
   * The fields every widget of this kind has, with a neutral value: put in when a hand-written one
   * leaves them out or has another type there (layout/sanitize.ts, fillShape).
   */
  required?: Partial<WidgetOwn<W>>;
  /** Ready-made widgets to pick from when adding one (KindVariant). */
  variants?: readonly KindVariant<W>[];
  /** The state the variant picker draws them in, where at rest they would all look empty. Default idle. */
  variantState?: WidgetState;
  /** A short name for this widget, e.g. its label. */
  name(widget: W): string | undefined;
  resolve(widget: W, ctx: ValueContext, options: ResolveOptions): R;
  Renderer: ComponentType<RendererProps<W, R>>;
  /** The states the editor previews; none for kinds that are always idle. */
  states?: readonly WidgetState[];
  /** Names for the states in the editor where the kind means something else by them (a lamp's unlit and lit). */
  stateLabels?: Partial<Record<WidgetState, string>>;
  /** Controls take presses and send their action. */
  control?: boolean;
  /** Whether the cell brightens while it's held. Default true. */
  pressFeedback?: boolean;
  /**
   * Whether it keeps square cells while the layout asks for them (Layout.squareCells). Default true;
   * screens and texts (memo, LCD, gauge, label) fill their area. A widget can override it (`square`).
   */
  square?: boolean;
  /** Buttons that show the game reacting to a press. */
  pending?: PendingRules<W>;
  /** Uploaded images it shows (icons.ts). */
  images?(widget: W): string[];
  /**
   * Widgets with several controls (a rocker's switches): what the part pressed sends, and every
   * action (to tell whether a layout sends keys). The renderer marks each part with `data-part`.
   * Without these, the widget's `action`.
   */
  actionOf?(widget: W, part: number): InputAction | undefined;
  actions?(widget: W): InputAction[];
  /** When the control (or one of its parts) shows its function as on: which of an action's two is sent goes by it (registry.ts, isOn). */
  onState?(widget: W, part: number): Condition | undefined;
  /** Brings a saved widget of this kind from an older shape to the current one (normalize.ts). */
  upgrade?(raw: Record<string, unknown>): Record<string, unknown>;
}

/** Types a kind definition (the registry keeps them loosely typed). */
export function defineKind<W extends Widget, R extends Resolved>(def: KindDef<W, R>): KindDef<W, R> {
  return def;
}

/** The colors a widget that doesn't set its own draws with: a button at rest, on and processing, and what is only good to know. */
export const STANDBY = themeRef("standby");
export const ACTIVE = themeRef("active");
export const PROCESSING = themeRef("processing");
export const INFO = themeRef("info");

/** The states a button with an in-game state previews in the editor. */
export const CONTROL_STATES: readonly WidgetState[] = ["idle", "pressed", "active", "processing"];
/** The states a plain push button previews. */
export const PUSH_STATES: readonly WidgetState[] = ["idle", "pressed"];

/** The results of a button's conditions, to notice when the game reacted to a press. */
export function signatureOf(conditions: (Condition | undefined)[], ctx: ValueContext): string {
  return conditions.map((c) => (c ? (evaluate(c, ctx) ? "1" : "0") : "-")).join("");
}

export function isPendingOver(pending: PendingPress, signature: string, now: number): boolean {
  return now >= pending.until || signature !== pending.signature;
}

/**
 * A button's state: pressed while held, then a pending press, then processing, then active, else
 * idle; the first match wins. Without conditions it's pressed or idle, a plain push button.
 */
export function controlState(processing: Condition | undefined, active: Condition | undefined, ctx: ValueContext, { pending, pressed, forced }: ResolveOptions): WidgetState {
  if (forced) return forced;
  if (pressed) return "pressed";
  if (pending && !isPendingOver(pending, signatureOf([processing, active], ctx), ctx.now)) return "processing";
  if (processing && evaluate(processing, ctx)) return "processing";
  if (active && evaluate(active, ctx)) return "active";
  return "idle";
}

/** The common part of a resolved widget. */
export function base(state: WidgetState, options: ResolveOptions, extra: Partial<Resolved> = {}): Resolved {
  return { state, inert: options.dimmed ?? false, animation: "none", ...extra };
}

/** Whether a lamp's condition matches (no condition: off). */
export function litBy(condition: Condition | undefined, ctx: ValueContext): boolean {
  return condition ? evaluate(condition, ctx) : false;
}

/** The states a lamp previews in the editor: unlit (idle) and lit (active). */
export const LAMP_STATES: readonly WidgetState[] = ["idle", "active"];
export const LAMP_STATE_LABELS: Partial<Record<WidgetState, string>> = { idle: "Unlit", active: "Lit" };

/** Whether a lamp is lit: the editor's forced preview, else `lit` (its condition's result). */
export function lampLit(lit: () => boolean, { forced }: ResolveOptions): boolean {
  return forced ? forced === "active" : lit();
}
