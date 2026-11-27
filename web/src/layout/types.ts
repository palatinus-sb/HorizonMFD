// The layout model (docs/PLAN.md 2.3, 2.5). Layouts are JSON files on the PC
// (server/src/ScDataTunnel.Core/Layouts/LayoutStore.cs), which keeps them opaque: this file is the schema.
// Grid positions are 0-based cells.

export const LAYOUT_VERSION = 1;

export interface Layout {
  id: string;
  /** Schema version, for future migrations. */
  version: number;
  name: string;
  grid: GridSize;
  /** Swipeable pages, e.g. "Flight", "Combat", "Mining". */
  pages: Page[];
  /** The screen the layout was made for; the viewer scales it to fit others (see fit.ts). */
  target?: LayoutTarget;
  theme?: Record<string, string>;
  /** Draw with the theme of the ship the player sits in (its manufacturer's preset, layout/presets.ts), when there is one. */
  themeFromVehicle?: boolean;
}

export interface GridSize {
  columns: number;
  rows: number;
  /** px between cells. */
  gap: number;
}

export interface LayoutTarget {
  /** CSS px. */
  width: number;
  height: number;
  orientation: Orientation;
  deviceId?: string;
  deviceName?: string;
}

export type Orientation = "portrait" | "landscape";

export interface Page {
  id: string;
  name: string;
  /** Visual frames behind widgets. */
  groups: Group[];
  widgets: Widget[];
}

export interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type WidgetType =
  | "button"
  | "toggle" // interactive
  | "indicator"
  | "bar"
  | "gauge"
  | "readout"
  | "label"; // display

export const INTERACTIVE_TYPES: readonly WidgetType[] = ["button", "toggle"];

export interface Widget {
  id: string;
  type: WidgetType;
  position: Cell;
  /** Template, see template.ts. */
  text?: string;
  /** A second, smaller line under the text (a template too). */
  subtitle?: string;
  /** How the text lines up in the widget. Default: centered. */
  align?: TextAlign;
  icon?: IconRef;
  /** The main value: bars, gauges, readouts, and `{value}` in text. */
  binding?: DataBinding;
  /** Omitted = fire-and-forget or static. */
  states?: WidgetStates;
  /** What pressing it does (button / toggle). */
  action?: InputAction;
  display?: ButtonOptions | BarOptions | GaugeOptions | ReadoutOptions;
  style?: WidgetStyle;
}

export type TextAlign = "left" | "center" | "right";

/**
 * A widget icon: an image uploaded to the PC, by name
 * (server/src/ScDataTunnel.Core/Layouts/ImageStore.cs). Symbols and emoji go in the text. See icons.ts.
 */
export type IconRef = { image: string };

/** A value read from telemetry. */
export interface ValueRef {
  /** A TelemetryStreamResponse field, e.g. "vehicle". */
  section: string;
  /** Dot path inside it, e.g. "state.flight.state.gear"; numbers index arrays. */
  path: string;
  /**
   * ms. Not applied for now: widgets always show the last value received, and the page says when
   * data stops coming. Kept so layouts that set it keep it.
   */
  maxAge?: number;
}

export interface ValueFormat {
  decimals?: number;
  unit?: string;
  /** Multiply before display, e.g. 100 for 0–1 → %. */
  scale?: number;
  enumLabels?: Record<string, string>;
}

export interface Zone {
  from: number;
  to: number;
  color: string;
}

export interface DataBinding extends ValueRef {
  format?: ValueFormat;
  /** Bars and gauges; `max` may come from data. */
  range?: { min: number; max: number | ValueRef };
  /** In raw (unscaled) units, like `range`. */
  zones?: Zone[];
}

/** Colors are for display widgets; buttons and toggles use only `fontSize` (their colors come from their states). */
export interface WidgetStyle {
  background?: string;
  foreground?: string;
  border?: string;
  fontSize?: "s" | "m" | "l" | "xl";
}

/**
 * Buttons are idle or pressed (while held); toggles are idle, active or processing. Display widgets
 * have no states (always idle). See {@link statesFor}.
 */
export type WidgetState = "idle" | "pressed" | "active" | "processing";

/** The states a widget type has, in the order the editor shows them; empty for display widgets. */
export function statesFor(type: WidgetType): readonly WidgetState[] {
  if (type === "button") return ["idle", "pressed"];
  if (type === "toggle") return ["idle", "active", "processing"];
  return [];
}

export type Animation = "none" | "pulse" | "blink";

export interface StateLook {
  text?: string;
  subtitle?: string;
  icon?: IconRef;
  /**
   * The frame color in this state (the border and the touch look's inner line): a theme reference
   * (`var(--theme-…)`) or any CSS color. Default: the theme's standby color, processing's color for processing.
   */
  color?: string;
  animation?: Animation;
}

export interface StateRule extends StateLook {
  when: Condition;
}

export interface WidgetStates {
  /** The standby look: buttons when not held, toggles when no other state matches. */
  idle?: StateLook;
  /** Buttons: the look while held. */
  pressed?: StateLook;
  /** Toggles: active (on, powered) when this matches. */
  active?: StateRule;
  /** Toggles: processing when this matches (checked before `active`). */
  processing?: StateRule;
  /** Toggles: after a press, show `processing` until a condition changes or this runs out. */
  pendingTimeoutMs?: number;
}

export type CompareOp = "==" | "!=" | ">" | ">=" | "<" | "<=";

export type Condition =
  | { ref: ValueRef; op: CompareOp; value: string | number | boolean }
  | { ref: ValueRef; op: "truthy" | "falsy" | "stale" }
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition };

export type GroupFrame = "none" | "line" | "chamfer" | "brackets" | "plate" | "hazard";

export interface Group {
  id: string;
  position: Cell;
  title?: string;
  titlePlacement?: "top-left" | "top-center" | "bottom-left" | "inside";
  frame: GroupFrame;
  style?: { background?: string; border?: string; padding?: number };
  /** Dims the group and ignores presses inside it. */
  disabledWhen?: Condition;
}

/** Buttons and toggles. */
export interface ButtonOptions {
  /** `touch` (the default when missing): a square touchscreen button; `plain`: the placeholder. */
  look: ButtonLook;
}

export type ButtonLook = "touch" | "plain";

export interface BarOptions {
  orientation: "horizontal" | "vertical";
  look: "continuous" | "segmented";
  segments?: number;
  showValue?: "none" | "inside" | "end";
  reverse?: boolean;
  /** Animate the fill between values and calm the number. Default on; stored only as `false`. */
  smooth?: boolean;
}

export interface GaugeOptions {
  look: "arc" | "ring" | "needle";
  sweep?: number;
  ticks?: { major: number; minor?: number; labels?: boolean };
  showValue?: boolean;
  /** Move the needle smoothly and calm the number. Default on; stored only as `false`. */
  smooth?: boolean;
}

export interface ReadoutOptions {
  label: string;
  labelPlacement: "left" | "top";
  screen: "lcd" | "segment" | "plain";
  digits?: number;
  showUnit?: boolean;
  /** Update the digits at most ~5 times a second. Default on; stored only as `false`. */
  smooth?: boolean;
}

// Key simulation (docs/PLAN.md 2.7, phase 5). Stored now so layouts don't change shape later.
export type Modifier = "lctrl" | "rctrl" | "lalt" | "ralt" | "lshift" | "rshift";

export interface KeyCombo {
  modifiers: Modifier[];
  key: string;
}

export type InputAction =
  | { kind: "tap"; keys: KeyCombo; durationMs?: number }
  | { kind: "hold"; keys: KeyCombo }
  | { kind: "longPress"; tap: KeyCombo; long: KeyCombo; thresholdMs: number }
  | { kind: "sequence"; steps: Array<{ keys: KeyCombo; delayMs: number }> }
  | { kind: "scAction"; action: string };

/** GET /layouts entries. */
export interface LayoutSummary {
  id: string;
  name: string;
  pages: number;
  updatedAt: string;
}
