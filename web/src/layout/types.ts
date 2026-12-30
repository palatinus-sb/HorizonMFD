import type { EventType } from "./activity";

// The layout model. Layouts are JSON files on the PC
// (server/src/HorizonMFD.Core/Layouts/LayoutStore.cs), which keeps them opaque: this file is the schema.
// Grid positions are 0-based cells.

/** 2: widgets are kinds, each with only its own options (version 1 widgets aren't loaded). */
export const LAYOUT_VERSION = 2;

export interface Layout {
  id: string;
  /** Schema version. */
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
  /**
   * Widgets keep square cells (like `object-fit: contain`), centered in their space, instead of
   * stretching with the screen.
   */
  squareCells?: boolean;
  /** The text widgets draw with; each text widget can override it (Texted). See fonts.ts. */
  font?: TextFont;
  /** Named values every widget's texts can show as `{name}`; a widget's own value of the same name wins. */
  namedValues?: NamedValue[];
}

/** A font for widget text: a CSS font-family and a size relative to each widget's own sizes. */
export interface TextFont {
  /** A CSS font-family list; it must be installed on the device that shows the layout. */
  family?: string;
  /** % of each widget's own text sizes, 50–200. Default 100. */
  size?: number;
}

/** The most columns, and rows, a grid can have. */
export const MAX_GRID = 48;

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
  /**
   * The viewer switches to this page when this turns true: once per change, so it can still be left by
   * hand while it stays true. When several pages' conditions turn true together, the first page wins.
   */
  showWhen?: Condition;
}

export interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}

// ---------- Widgets ----------
// Each kind has only its own options. Text fields are templates (template.ts): `{section.path}`
// fills in a field, `{value}` the widget's own value. Colors are theme references
// (`var(--theme-…)`) or any CSS color. A widget's kind never changes. The definitions (defaults,
// how each is drawn and edited) are in web/src/widgets/.

interface WidgetBase {
  id: string;
  position: Cell;
  /**
   * While the layout keeps square cells (Layout.squareCells): true keeps this widget square, false
   * lets it fill its area. Default: its kind's (widgets/kind.ts, KindDef.square).
   */
  square?: boolean;
  /** The viewer doesn't show the widget while this matches (its cells stay empty); the editor marks it. */
  hiddenWhen?: Condition;
  /** Fades the widget while this matches, and a control ignores presses: like its group's `disabledWhen`, for one widget. */
  dimmedWhen?: Condition;
}

/** Widgets with template text: named values their texts can show as `{name}` (over the layout's). */
interface Templated {
  namedValues?: NamedValue[];
}

/** Widgets that draw text: their own font over the layout's. */
interface Texted extends Templated {
  font?: TextFont;
}

/**
 * What pressing a control does on the PC. The server looks it up here when the button is pressed
 * (server/src/HorizonMFD.Core/Layouts/WidgetActions.cs): it knows a widget's `id`, its `action` and a
 * rocker's `switches[].action`. A kind that keeps actions elsewhere needs a change there too.
 */
interface Control {
  action?: InputAction;
}

/**
 * What a button's in-game state adds: active and processing (checked first) when their conditions
 * match, and processing for a while after a press. Without conditions it's a plain push button.
 */
interface InGameState {
  /** After a press, show processing until a condition changes or this runs out. */
  pendingTimeoutMs?: number;
}

/**
 * A state of a button: when it applies (its condition, set in the Data tab) and what changes (its
 * look, in the Look tab). Either may be set alone: without a condition it shows only in the preview
 * and, for processing, during a pending press.
 */
export interface ToggleState {
  when?: Condition;
  label?: string;
  sublabel?: string;
  color?: string;
  animation?: Animation;
}

/** A button that can show processing steadily instead of blinking. */
interface SteadyOption {
  /** Processing (or a pending press) shows lit steadily instead of blinking. */
  steadyProcessing?: boolean;
}

/** A touchscreen button: an unfilled box whose frame lights while held, active or processing. */
export interface TouchButton extends WidgetBase, Texted, Control, InGameState {
  kind: "touch-button";
  label: string;
  sublabel?: string;
  icon?: IconRef;
  /** The frame, on too unless `active` has its own. Default: the theme's standby color, and its active color when held or on. */
  color?: string;
  /** The frame while held. Default: as when on. */
  pressedColor?: string;
  active?: ToggleState;
  processing?: ToggleState;
}

/** A cockpit key with a glowing frame inside its cap (lit when held, active or processing). */
export interface LitKey extends WidgetBase, Texted, Control, InGameState, SteadyOption {
  kind: "lit-key";
  label: string;
  sublabel?: string;
  /** The legend glows in the state's color instead of being painted white. */
  litLegend?: boolean;
  /** The frame, on too unless `active` has its own. Default: the theme's standby color, and its active color when held or on. */
  color?: string;
  active?: ToggleState;
  processing?: ToggleState;
}

/** A cockpit key after an airliner's autopilot panel: the legend, and a light under it that shows the state. */
export interface ApKey extends WidgetBase, Texted, Control, InGameState, SteadyOption {
  kind: "ap-key";
  label: string;
  /** LED cells (default) or one rounded bar. */
  light?: "checker" | "solid";
  /** The light. Default: the theme's active color. */
  color?: string;
  active?: ToggleState;
  processing?: ToggleState;
}

/** One switch of a rocker widget: a control of its own. */
export interface RockerSwitch extends Control, InGameState, SteadyOption {
  /** Engraved under the switch. */
  label: string;
  active?: ToggleState;
  processing?: ToggleState;
  /** The pip lit in the frame color in standby, as a hint. */
  armed?: boolean;
}

/** One or two rocker switches in a glowing slot, each with its own action and state. */
export interface Rocker extends WidgetBase, Texted {
  kind: "rocker";
  switches: RockerSwitch[];
  /** Where a single switch sits in the cell. Default: center. */
  align?: TextAlign;
  /** The slot's outline. Default: the theme's standby color. */
  color?: string;
  /** The pip when active. Default: the theme's active color. */
  onColor?: string;
}

/**
 * One legend of a split-legend pushbutton: a lamp of its own. It lights while held (if asked),
 * blinks during its pending time after a press or while `blinkWhen` matches, shines while
 * `litWhen` matches, and is dark otherwise.
 */
export interface Legend {
  text: string;
  color?: string;
  litWhen?: Condition;
  blinkWhen?: Condition;
  litWhileHeld?: boolean;
  /** ms: blink after a press until this runs out or this legend's conditions change. */
  pendingMs?: number;
  /** After a press it lights steadily instead of blinking (`blinkWhen` still blinks). */
  pendingSteady?: boolean;
  /** A rectangle around the text, lit with it. */
  boxed?: boolean;
}

/** A cockpit pushbutton with two legends, each lit on its own. */
export interface SplitButton extends WidgetBase, Texted, Control {
  kind: "split-button";
  top: Legend;
  bottom: Legend;
}

/**
 * How a lamp looks while unlit; unset parts keep the default (the text is shared with the lit state,
 * the color is the kind's dim look).
 */
export interface LampLook {
  label?: string;
  sublabel?: string;
  color?: string;
}

/** A lamp: a bar on one edge that lights. */
export interface EdgeLamp extends WidgetBase, Texted {
  kind: "edge-lamp";
  label: string;
  sublabel?: string;
  lit?: Condition;
  unlit?: LampLook;
  /** The side the bar is on; the text aligns to it. Default: left. */
  edge?: EdgeSide;
  /** How long the bar is: unset follows the cell, "content" the text, a number is a percentage of the side. */
  edgeLength?: "content" | number;
  /** The bar's thickness in px. Default: 4. */
  edgeWidth?: number;
  /** Default: the theme's active color. */
  color?: string;
}

/** The game's HUD style: a label in a thin box over a value. */
export interface HudTag extends WidgetBase, Texted {
  kind: "hud-tag";
  label: string;
  value?: DataBinding;
  lit?: Condition;
  color?: string;
  /** Its `label` and `color` (the value line stays bound). */
  unlit?: LampLook;
}

/** An icon, grey when off and in color when lit. */
export interface IconLamp extends WidgetBase, Texted {
  kind: "icon-lamp";
  icon?: IconRef;
  label?: string;
  sublabel?: string;
  lit?: Condition;
  color?: string;
  unlit?: LampLook;
}

/** The game's MFD annunciator (PWR, WPN, SHLD…), driven by an AnnunciatorState field. */
export interface Annunciator extends WidgetBase, Texted {
  kind: "annunciator";
  label: string;
  sublabel?: string;
  source?: ValueRef;
  nominal?: string;
  caution?: string;
  warning?: string;
}

export interface MemoLine {
  text: string;
  /** Shown while this matches; always shown without one. */
  when?: Condition;
  /** Default: the theme's active color. */
  color?: string;
}

/** Monospace lines on a black screen, each shown by its own condition. */
export interface Memo extends WidgetBase, Texted {
  kind: "memo";
  lines: MemoLine[];
  /** Default: left. */
  align?: TextAlign;
  /** Where the lines sit on the screen. Default: middle. */
  valign?: VerticalAlign;
  /** Breaks long lines onto more lines instead of cutting them short. */
  wrap?: boolean;
}

/** A 2-line character LCD. */
export interface Lcd extends WidgetBase, Templated {
  kind: "lcd";
  lines: [string, string];
  /**
   * A telemetry value for each line (null for none). A line with one is justified: its text at the
   * left, the formatted value at the right edge (`align` is for lines without one).
   */
  values?: [DataBinding | null, DataBinding | null];
  align?: TextAlign;
  /** The backlight is on while this matches; always without one. */
  lit?: Condition;
  backlight?: string;
  /** While the backlight is off: other text per line (null: the same), and the glass's tint. */
  unlit?: { lines?: [string | null, string | null]; color?: string };
  /** Light characters on the backlight (the blue modules). */
  negative?: boolean;
  /** Characters per line. Default 16. */
  columns?: number;
}

/** A colored end of a gauge's track. */
export interface GaugeCap {
  color: string;
  /** How much of the track it takes, 1–50 %. */
  percent: number;
}

/** A value as a fill along a track (the game's HUD bars): patterned, with colored ends and a mark at the value. */
export interface Gauge extends WidgetBase, Texted {
  kind: "gauge";
  label?: string;
  value?: DataBinding;
  orientation: "horizontal" | "vertical";
  /** Fill from the other end. */
  reverse?: boolean;
  /** Default `lines`. */
  pattern?: "solid" | "lines" | "checker";
  /** The low end (where the fill starts) and the high end. Always shown, brighter where filled. */
  startCap?: GaugeCap;
  endCap?: GaugeCap;
  /** A line across the track at the value. */
  marker?: boolean;
  /** `label`: on the label's line, above the track (horizontal only; vertical shows it at the end). */
  showValue?: "none" | "inside" | "end" | "label";
  /** Animate the fill between values and calm the number. Default on; stored only as `false`. */
  smooth?: boolean;
  /** The body, when no rule or zone applies. Default: the theme's active color. */
  color?: string;
  /** Body colors by condition, checked in order; the first that matches wins over zones and `color`. */
  colorWhen?: ColorRule[];
}

/** A color used while its condition matches; never without one. */
export interface ColorRule {
  when?: Condition;
  color: string;
}

/** A text: fixed (with placeholders) or, with `source`, a value from telemetry; one line unless it wraps. */
export interface Label extends WidgetBase, Texted {
  kind: "label";
  text: string;
  source?: DataBinding;
  align?: TextAlign;
  /** Where the line sits in its cell. Default: middle. */
  valign?: VerticalAlign;
  size?: "s" | "m" | "l" | "xl";
  color?: string;
  /** Breaks the text onto more lines (and at line breaks) instead of cutting it short. */
  wrap?: boolean;
  /** Shrinks the text (down to 30 %) until it fits its cell. */
  fit?: boolean;
}

// ---------- Ship & player indicators ----------

/** A built-in icon (web/src/widgets/glyphs.tsx): a widget icon can be one (IconRef). */
export type GlyphName =
  | "heart"
  | "oxygen"
  | "lungs"
  | "hunger"
  | "thirst"
  | "body"
  | "body-temp"
  | "thermometer"
  | "radiation"
  | "pulse"
  | "pill"
  | "pressure"
  | "gravity"
  | "ship"
  | "shield"
  | "quantum"
  | "badge"
  | "power-weapons"
  | "power-thrusters"
  | "power-shields"
  | "power-quantum"
  | "power-radar"
  | "power-life-support"
  | "power-coolers"
  | "power-tractor"
  | "power-mining"
  | "power-salvage"
  | "power-offline"
  | "mode-gun"
  | "mode-missile"
  | "mode-scan"
  | "mode-flight"
  | "mode-quantum"
  | "sig-ir"
  | "sig-em"
  | "sig-cs";

/**
 * When a reading is a caution, a warning or critical: below or above these. The worst is checked
 * first. In the game's units (before scale), like a range and zones.
 */
export interface Thresholds {
  cautionBelow?: number;
  warningBelow?: number;
  criticalBelow?: number;
  cautionAbove?: number;
  warningAbove?: number;
  criticalAbove?: number;
}

/**
 * The ship's shields: one arc per face the game sends (vehicle › state.shields.faces), each filled by
 * its strength, around a ship in the color of its hull (vehicle › state.health).
 */
export interface Shield extends WidgetBase, Texted {
  kind: "shield";
  /** The faces' range. Default 0–1. */
  faceRange?: { min: number; max: number };
  /** The overall number, for a ship with one face; several faces have a number each. */
  level?: DataBinding;
  /** The numbers by the arcs. Default on; stored only as `false`. */
  showLevel?: boolean;
  /** Colors the ship by the hull's health, with its number under it. Default on; stored only as `false`. */
  showHull?: boolean;
  /** Flashes a face or the hull when it goes down by a hit (layout/hits.ts). Default on; stored only as `false`. */
  flashHits?: boolean;
  icon?: IconRef;
  /** A face at strength. Default: the theme's info color. */
  color?: string;
  /** A sound hull. Default: the theme's success color. */
  hullColor?: string;
  cautionColor?: string;
  /** Default: the theme's not-sent color. */
  warningColor?: string;
  /** % of the face range, and of the hull: below this is a caution, below `warningBelow` a warning. */
  cautionBelow?: number;
  warningBelow?: number;
}

/** A quantum drive's phase as the quantum widget shows it (layout/quantum.ts). */
export type QuantumPhase = "off" | "idle" | "spooling" | "online" | "calibrating" | "ready" | "traveling" | "cooldown";

/** The quantum drive: spool and calibration on two opposite arcs, then the ETA and distance while traveling. */
export interface QuantumTravel extends WidgetBase, Texted {
  kind: "quantum";
  /** The VehicleQuantumTravel message. Default: vehicle › state.quantum_travel. */
  source?: ValueRef;
  /** A title over the ring, e.g. "QT". */
  label?: string;
  /** Default on; stored only as `false`. */
  showDestination?: boolean;
  /** Default on; stored only as `false`. */
  showDistance?: boolean;
  /** Spooling, online and calibrating. Default: the theme's info color. */
  alignColor?: string;
  /** Ready to jump, and the arcs while traveling. Default: the theme's available color. */
  readyColor?: string;
  /** The ETA's label and the progress bar. Default: the theme's active color. */
  travelColor?: string;
  /** Default: the theme's not-sent color. */
  cooldownColor?: string;
  /** Each phase's text instead of the default (e.g. "CALIBRATING"). */
  phaseLabels?: Partial<Record<QuantumPhase, string>>;
}

/** The ship's heading as a compass strip that slides under a fixed marker. */
export interface Heading extends WidgetBase, Texted {
  kind: "heading";
  /** Degrees clockwise from north. Default: vehicle › state.flight.instruments.heading, without decimals. */
  value?: DataBinding;
  /** Where the number is: `above` the strip (default), `inline` over its middle, or not at all (`strip`). */
  look?: "above" | "inline" | "strip";
  /** Degrees the strip shows, 30–360. Default 90. */
  span?: number;
  /** The strip. Default: the theme's standby color. */
  color?: string;
  /** Default: the theme's active color. */
  markerColor?: string;
}

/** Where the player is (actor › state.location): the place, what it's in, the jurisdiction and armistice zones. */
export interface Location extends WidgetBase, Texted {
  kind: "location";
  /** `place` (default): the innermost place shown large, under the ones around it; `tree`: a line for each, indented. */
  look?: "place" | "tree";
  /** Where its lines go; a tree moves as a whole. Default left. */
  align?: TextAlign;
  /** The star system: the first name the game sends. Default on; stored only as `false`. */
  showSystem?: boolean;
  /** Every name between the first and the last. Default on; stored only as `false`. */
  showBetween?: boolean;
  /** Where the player is: the last name. Default on; stored only as `false`. */
  showPlace?: boolean;
  /** Default on; stored only as `false`. */
  showJurisdiction?: boolean;
  /** Default on; stored only as `false`. */
  showArmistice?: boolean;
  /** The place. Default: the theme's text color. */
  color?: string;
  /** The armistice badge. Default: the theme's info color. */
  armisticeColor?: string;
}

/** What the contract widget shows: the tracked one, a list of all held, or the tracked one with the list a tap away. */
export type ContractShow = "tracked" | "list" | "both";

/**
 * The contract the player tracks (actor › state.tracked_contract): what to do now, the progress and
 * the time left. Also all the others held (log_contracts, from the game's log), by `show`.
 */
export interface Contract extends WidgetBase, Texted {
  kind: "contract";
  /** Default `tracked`. */
  show?: ContractShow;
  /** `card` (default), or `compact`: two lines, the title and the objective. */
  look?: "card" | "compact";
  /** The card's title line, e.g. "CONTRACT". */
  label?: string;
  /** Who gave it, on the card. Default on; stored only as `false`. */
  showGiver?: boolean;
  /** Default on; stored only as `false`. */
  showProgress?: boolean;
  /** Default on; stored only as `false`. */
  showTime?: boolean;
  /** Shown while there is none. Default "NO CONTRACT TRACKED", or "NO CONTRACTS" with the list. */
  emptyText?: string;
  /** The progress, the objective's arrow and the list's mark. Default: the theme's active color. */
  color?: string;
}

/** The ship's weapons (weapons › weapons) and which are ready to fire. */
export interface Weapons extends WidgetBase, Texted {
  kind: "weapons";
  /** A title line, e.g. "WEAPONS". */
  label?: string;
  /** A line for every weapon, instead of one for all of the same type. */
  separate?: boolean;
  /** The maker's code before the name, e.g. "KLWE". */
  showMaker?: boolean;
  /** Shown while there are none. Default "NO WEAPONS". */
  emptyText?: string;
  /** Ready to fire. Default: the theme's available color. */
  readyColor?: string;
}

/** The stats a vital tile has a preset for (web/src/widgets/vitalPresets.ts). */
export type VitalPreset =
  | "health"
  | "oxygen"
  | "breathable-air"
  | "hunger"
  | "thirst"
  | "body-temperature"
  | "external-temperature"
  | "radiation"
  | "heart-rate"
  | "intoxication"
  | "pressure"
  | "gravity"
  | "crime-stat";

/**
 * How a vital tile shows its value's range: an arc open at the bottom, a full circle that empties clockwise from the top, a
 * bar along the right edge, or the gauge drawn in its icon (a thermometer's column).
 */
export type VitalIndicator = "arc" | "circle" | "bar" | "glyph";

/** A character stat tile: a glyph (in a ring for values with a range), a value, and caution, warning and critical looks. */
export interface Vital extends WidgetBase, Texted, Thresholds {
  kind: "vital";
  /** The variant it was made from (the editor names it after it); its fields are its own from then on. */
  preset?: VitalPreset;
  value?: DataBinding;
  /** How the value's range shows (unset: not at all). */
  indicator?: VitalIndicator;
  icon?: IconRef;
  /** The big line. Default `{value}`. */
  label?: string;
  /** Draws the big line inside the glyph (a badge's number) instead of under it. */
  valueInside?: boolean;
  sublabel?: string;
  /** Shows `sublabel` (e.g. "CRIME"). Default on; stored only as `false`, so the text is kept while hidden. */
  showSublabel?: boolean;
  /** Draws the dark plate (fill, frame and shadow) behind it. Default off: the tile sits on the page. Critical fills red either way. */
  plate?: boolean;
  /** Default: the theme's text color. */
  color?: string;
  /** Default: the theme's processing color. */
  cautionColor?: string;
  /** The glyph, ring and text in a warning. Default: the theme's not-sent color. */
  warningColor?: string;
  /** The plate's fill when critical. Default: the warning color. */
  criticalColor?: string;
}

/** The RSI toggle: a rounded box whose square sits at the left (off color) or, when on, at the right (on color). */
export interface Toggle extends WidgetBase, Texted, Control, InGameState {
  kind: "toggle";
  /** Beside the box. */
  label?: string;
  /** On while this matches. */
  on?: Condition;
  /** Processing while this matches (checked first): the square pulses in the theme's processing color, on its side. */
  processing?: Condition;
  /** Where the label sits, beside the box. Default: right. */
  labelSide?: "left" | "right" | "above" | "below";
  /** The label and the box at opposite edges of the cell (space between them) instead of together in the middle. */
  spread?: boolean;
  /** The square when on. Default: the theme's text color. */
  color?: string;
  /** The square when off. Default: the theme's not-sent color. */
  offColor?: string;
}

/** How the body figure and the names beside it show: both, or one of them. */
export type FigureDisplay = "both" | "figure" | "names";

/** What the player wears and carries (log_loadout, from the game's log): armor, weapons and tools with their parts, supplies. */
export interface Loadout extends WidgetBase, Texted {
  kind: "loadout";
  /** A title line, e.g. "LOADOUT". */
  label?: string;
  /** Default on; stored only as `false`. */
  showArmor?: boolean;
  /** How the armor shows. Default `both`. */
  armor?: FigureDisplay;
  /** Outlines injured parts on the figure in the color of how bad they are (log_injuries). Default off. */
  markInjuries?: boolean;
  /** Weapons and tools. Default on; stored only as `false`. */
  showWeapons?: boolean;
  /** Spare magazines, pens, grenades… Default on; stored only as `false`. */
  showSupplies?: boolean;
  /** Shown while there is nothing. Default "NO GEAR". */
  emptyText?: string;
  /** What is in the hand. Default: the theme's active color. */
  color?: string;
  /** The figure. Default: the theme's standby color. */
  figureColor?: string;
}

/** The player's injuries (log_injuries, from the game's log). */
export interface Injuries extends WidgetBase, Texted {
  kind: "injuries";
  /** A title line, e.g. "INJURIES". */
  label?: string;
  /** Default `both`. */
  show?: FigureDisplay;
  /** Shown while there are none, but not with the figure alone. Default "NO INJURIES". */
  emptyText?: string;
  /** The figure's outline. Default: the theme's standby color. */
  figureColor?: string;
}

/** What happened to the player, the newest first (log_activity, from the game's log). */
export interface Activity extends WidgetBase, Texted {
  kind: "activity";
  /** A title line, e.g. "ACTIVITY". */
  label?: string;
  /** Which events show. Default: the highlights (layout/activity.ts), without those that come most often. */
  types?: EventType[];
  /** Shown while there are none. Default "NO ACTIVITY". */
  emptyText?: string;
}

export type Widget = TouchButton | Toggle | SplitButton | LitKey | ApKey | Rocker | EdgeLamp | HudTag | IconLamp | Annunciator | Memo | Lcd | Gauge | Label | Shield | QuantumTravel | Vital | Heading | Location | Contract | Weapons | Loadout | Injuries | Activity;

export type WidgetKind = Widget["kind"];

/** A widget's own fields: what its editor changes. */
export type WidgetOwn<W extends Widget> = Omit<W, "id" | "position" | "kind">;

export type TextAlign = "left" | "center" | "right";

export type VerticalAlign = "top" | "middle" | "bottom";

export type EdgeSide = "left" | "right" | "top" | "bottom";

/**
 * A widget icon: a built-in glyph (web/src/widgets/glyphs.tsx, drawn in the widget's text color),
 * or an image uploaded to the PC, by name (server/src/HorizonMFD.Core/Layouts/ImageStore.cs).
 * Symbols and emoji go in the text. See icons.ts.
 */
export type IconRef = { image: string } | { glyph: GlyphName };

/** A value read from telemetry. */
export interface ValueRef {
  /** A TelemetryStreamResponse field, e.g. "vehicle". */
  section: string;
  /** Dot path inside it, e.g. "state.flight.state.gear"; after a list, a number is an index, and `first`, `last` and `length` work too. */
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
  /** Texts by enum name, or by `true` and `false` for a yes/no value. */
  enumLabels?: Record<string, string>;
  /**
   * Numbers below this show as missing (—), e.g. an altitude that stops meaning much in space. In
   * raw (unscaled) units, like `range`.
   */
  showMin?: number;
  /** Numbers above this show as missing (—). Raw units, like `showMin`. */
  showMax?: number;
  /**
   * `showMin`/`showMax` compare the number's size, ignoring its sign: for values that go both ways,
   * like vertical speed, `showMin: 1` hides −1…1 and `showMax: 1000` hides beyond ±1000.
   */
  showAbsolute?: boolean;
  /** Shown instead of — when the value is missing or outside `showMin`/`showMax` (a space shows nothing). */
  missingText?: string;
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

/**
 * A value with a name, for templates: `{name}` (or `{name:N}` for N decimals) shows it with its format.
 * Names start with a letter and have letters, digits and _ (NAMED_VALUE_NAME); `value` is the widget's own binding.
 */
export interface NamedValue extends DataBinding {
  name: string;
}

/**
 * Buttons are pressed while held, else processing or active by their conditions, else idle. Lamps
 * (and the LCD's backlight) are active while lit, idle while unlit. Other widgets are always idle.
 */
export type WidgetState = "idle" | "pressed" | "active" | "processing";

export type Animation = "none" | "pulse" | "blink";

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
  /** `borderWidth`: px, the frame's line (or stripes, or ticks); unset is the frame style's own (FRAME_BORDER). */
  style?: { background?: string; border?: string; borderWidth?: number; padding?: number };
  /** The title's font: unset parts follow the layout's family and the default size (100 %). */
  font?: TextFont;
  /** Default: the theme's dim text. */
  titleColor?: string;
  /** The title in capitals, letter-spaced, as stenciled on a panel. */
  titleUpper?: boolean;
  /**
   * Its gaps between rows, and between columns, are each as wide as its widest: the page widens
   * some gaps for other groups' frames (layout/spacing.ts), which can leave a group's own uneven.
   */
  evenGaps?: boolean;
  /** Dims the group and ignores presses inside it. */
  disabledWhen?: Condition;
}

// Key simulation: what a control sends (server/src/HorizonMFD.Core/Input/InputActions.cs).
export type Modifier = "lctrl" | "rctrl" | "lalt" | "ralt" | "lshift" | "rshift";

export interface KeyCombo {
  modifiers: Modifier[];
  key: string;
}

/** A step taps a key or triggers a Star Citizen action, `delayMs` after the one before it. */
export type SequenceStep = { keys: KeyCombo; delayMs: number } | { action: string; holdMs?: number; delayMs: number };

export type InputAction =
  | { kind: "tap"; keys: KeyCombo; durationMs?: number }
  | { kind: "hold"; keys: KeyCombo }
  | { kind: "longPress"; tap: KeyCombo; long: KeyCombo; thresholdMs: number }
  | { kind: "sequence"; steps: SequenceStep[] }
  /**
   * Triggers a Star Citizen action by name, without a key. `offAction` is sent instead while the
   * function is on: while `onWhen` matches, or without it while the button shows its lit state
   * (KindDef.onState). `holdMs`: how long the game holds it, for the few that can be.
   */
  | { kind: "scAction"; action: string; offAction?: string; onWhen?: Condition; holdMs?: number; confirm?: ActionConfirm };

/**
 * A guard against pressing a button by accident, checked on the PC: `hold` sends once it was held for
 * `ms` (default 1000), `tap` on a second tap within `ms` (default 3000) of the first.
 */
export interface ActionConfirm {
  mode: "hold" | "tap";
  ms?: number;
}

/** GET /layouts entries. */
export interface LayoutSummary {
  id: string;
  name: string;
  pages: number;
  updatedAt: string;
  /** The size of the screen it was made for (LayoutTarget), when it has one. */
  target?: { width: number; height: number } | null;
}
