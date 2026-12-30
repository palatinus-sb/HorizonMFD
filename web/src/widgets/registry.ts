import { evaluate } from "../layout/conditions";
import type { Condition, InputAction, Layout, Widget, WidgetKind } from "../layout/types";
import { mergeValues } from "../layout/template";
import type { ValueContext } from "../layout/values";
import { activityKind } from "./activity";
import { annunciatorKind } from "./annunciator";
import { contractKind } from "./contract";
import { gaugeKind } from "./gauge";
import { edgeLampKind } from "./edgeLamp";
import { headingKind } from "./heading";
import { hudTagKind } from "./hudTag";
import { iconLampKind } from "./iconLamp";
import { type KindDef, type KindGroup, type KindVariant, type PendingPress, type ResolveOptions, type Resolved } from "./kind";
import { injuriesKind } from "./injuries";
import { labelKind } from "./label";
import { lcdKind } from "./lcd";
import { loadoutKind } from "./loadout";
import { locationKind } from "./location";
import { memoKind } from "./memo";
import { apKeyKind, litKeyKind } from "./physical";
import { quantumKind } from "./quantum";
import { rockerKind } from "./rocker";
import { shieldKind } from "./shield";
import { splitButtonKind } from "./split";
import { toggleKind } from "./toggle";
import { touchButtonKind } from "./touch";
import { vitalKind } from "./vital";
import { weaponsKind } from "./weapons";

// Every widget kind; the palette sorts them by name. Generic code (viewer, editor) only goes through here.

// The definitions take their own widget type; the registry hands them any widget of their kind.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyKind = KindDef<any, any>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const KINDS: { [K in WidgetKind]: KindDef<Extract<Widget, { kind: K }>, any> } = {
  "touch-button": touchButtonKind,
  toggle: toggleKind,
  "split-button": splitButtonKind,
  "lit-key": litKeyKind,
  "ap-key": apKeyKind,
  rocker: rockerKind,
  "edge-lamp": edgeLampKind,
  "hud-tag": hudTagKind,
  "icon-lamp": iconLampKind,
  annunciator: annunciatorKind,
  memo: memoKind,
  lcd: lcdKind,
  gauge: gaugeKind,
  label: labelKind,
  shield: shieldKind,
  quantum: quantumKind,
  weapons: weaponsKind,
  loadout: loadoutKind,
  heading: headingKind,
  location: locationKind,
  contract: contractKind,
  vital: vitalKind,
  injuries: injuriesKind,
  activity: activityKind,
};

export const KIND_GROUPS: Array<{ group: KindGroup; title: string }> = [
  { group: "controls", title: "Controls" },
  { group: "readouts", title: "Readouts" },
  { group: "status", title: "Ship & player" },
];

export function isKind(kind: unknown): kind is WidgetKind {
  return typeof kind === "string" && Object.hasOwn(KINDS, kind);
}

/** The ready-made widgets a kind is added from; empty for kinds added as they are. */
export function kindVariants(kind: WidgetKind): readonly KindVariant<Widget>[] {
  return (KINDS[kind] as AnyKind).variants ?? [];
}

/** Whether adding the kind asks which variant (the editor's variant picker). */
export function hasVariants(kind: WidgetKind): boolean {
  return kindVariants(kind).length > 0;
}

/** A widget's kind definition. */
export function kindOf(widget: Pick<Widget, "kind">): AnyKind {
  return KINDS[widget.kind] as AnyKind;
}

/** The context a widget's texts render in: its own named values over the layout's (ctx.values). */
export function withWidgetValues(ctx: ValueContext, widget: Widget): ValueContext {
  const own = "namedValues" in widget ? widget.namedValues : undefined;
  if (!own?.length) return ctx;
  return { ...ctx, values: mergeValues(ctx.values, own) };
}

export function resolveWidget(widget: Widget, ctx: ValueContext, options: ResolveOptions = {}): Resolved {
  return kindOf(widget).resolve(widget, withWidgetValues(ctx, widget), options);
}

/** Whether it takes presses and sends its action. */
export function isControl(widget: Widget): boolean {
  return kindOf(widget).control === true;
}

/** Its kind's default for square cells (KindDef.square). */
export function kindKeepsSquare(widget: Pick<Widget, "kind">): boolean {
  return kindOf(widget).square ?? true;
}

/** Whether it keeps square cells while the layout asks for them: its own choice, else its kind's. */
export function keepsSquare(widget: Widget): boolean {
  return widget.square ?? kindKeepsSquare(widget);
}

/** A name for the widget in the editor: its label, else its id. */
export function widgetName(widget: Widget): string {
  return kindOf(widget).name(widget)?.split("\n")[0].trim() || widget.id;
}

/** Starts the pending window after a press, or undefined when the widget has none (buttons with a pending time do). */
export function startPending(widget: Widget, ctx: ValueContext, part?: number): PendingPress | undefined {
  return kindOf(widget).pending?.start(widget, ctx, part);
}

/** What pressing the widget (or one of its parts) sends. */
export function actionOf(widget: Widget, part = 0): InputAction | undefined {
  const def = kindOf(widget);
  if (def.actionOf) return def.actionOf(widget, part);
  return "action" in widget ? widget.action : undefined;
}

/** The condition of the lit state a control (or one of its parts) has of its own. */
export function onStateOf(widget: Widget, part = 0): Condition | undefined {
  return kindOf(widget).onState?.(widget, part);
}

/** Whether the function a press is for is on, so its `offAction` is sent. One the game doesn't report counts as off. */
export function isOn(widget: Widget, part: number, ctx: ValueContext): boolean {
  const action = actionOf(widget, part);
  const when = (action?.kind === "scAction" ? action.onWhen : undefined) ?? onStateOf(widget, part);
  return when !== undefined && evaluate(when, withWidgetValues(ctx, widget));
}

/** Every action the widget can send. */
export function widgetActions(widget: Widget): InputAction[] {
  const def = kindOf(widget);
  if (def.actions) return def.actions(widget);
  return "action" in widget && widget.action ? [widget.action] : [];
}

export function isPendingOver(pending: PendingPress, widget: Widget, ctx: ValueContext): boolean {
  return kindOf(widget).pending?.isOver(pending, widget, ctx) ?? true;
}

/** A saved widget in its kind's current shape (normalize.ts). */
export function upgradeWidget<T extends { kind?: unknown }>(raw: T): T {
  return isKind(raw.kind) ? ((kindOf({ kind: raw.kind }).upgrade?.(raw) ?? raw) as T) : raw;
}

/** The uploaded images a widget shows. */
export function widgetImages(widget: Widget): string[] {
  return kindOf(widget).images?.(widget) ?? [];
}

/** True when a widget on any page shows the uploaded image. */
export function layoutUsesImage(layout: Layout, name: string): boolean {
  return layout.pages.some((page) => page.widgets.some((w) => widgetImages(w).includes(name)));
}
