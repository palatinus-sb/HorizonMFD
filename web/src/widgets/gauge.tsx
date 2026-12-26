import styled from "@emotion/styled";
import type { CSSProperties } from "react";
import { MONO_FAMILY } from "../layout/fonts";
import { ruleColor } from "../layout/conditions";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { Gauge, GaugeCap } from "../layout/types";
import { CheckField, Hint, NumberField, PanelSection, Row, SelectField, type Option } from "../editor/controls";
import { ColorRulesFields } from "../editor/ColorRulesFields";
import { ColorRow, SmoothField, TemplateRow, ValueSection } from "../editor/fields";
import { fitPx, fitText, Sub } from "./parts";
import { useThrottled } from "./useThrottled";
import { base, defineKind, type EditorProps, type RendererProps, type Resolved } from "./kind";
import { boundValue } from "./value";

// A value as a fill along a track, after the game's HUD bars: the track is patterned (slats,
// checker squares or solid), its ends can carry colored caps (shown dim, bright where filled), and
// a line can mark the value.

/** The fill glides between values (telemetry arrives ~10 times a second). */
const GLIDE_MS = 150;
/** The number changes at most ~5 times a second, so the digits stay readable. */
const NUMBER_INTERVAL_MS = 200;
/** px across the track. */
const THICKNESS = 14;

type Pattern = NonNullable<Gauge["pattern"]>;

interface GaugeResolved extends Resolved {
  label?: string;
  value?: string;
  fraction?: number;
}

const Box = styled.div<{ vertical: boolean }>`
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: ${(p) => (p.vertical ? "center" : "stretch")};
  justify-content: center;
  gap: ${fitPx(4)};
  box-sizing: border-box;
  padding: ${fitPx(6)} ${fitPx(8)};
  overflow: hidden;
`;

const Line = styled.div<{ vertical: boolean }>`
  display: flex;
  flex-direction: ${(p) => (p.vertical ? "column" : "row")};
  align-items: center;
  gap: ${fitPx(8)};
  ${(p) => (p.vertical ? "flex: 1; min-height: 0;" : "")}
`;

/** The label and the number on one line above the track: apart, or the number centered without a label. */
const Header = styled.div`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: ${fitPx(8)};
  min-width: 0;
  &[data-centered="true"] {
    justify-content: center;
  }
  & > :first-of-type:not(:last-child) {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  & > :last-child {
    flex: none;
  }
`;

const Track = styled.div<{ vertical: boolean }>`
  position: relative;
  flex: 1;
  ${(p) => (p.vertical ? `width: ${THICKNESS}px; min-height: 0; align-self: center;` : `height: ${THICKNESS}px; min-width: 0;`)}
`;

const Layer = styled.div`
  position: absolute;
  inset: 0;
`;

const Marker = styled.div<{ vertical: boolean }>`
  position: absolute;
  background: var(--theme-text);
  box-shadow: 0 0 3px rgb(0 0 0 / 0.6);
  ${(p) => (p.vertical ? "left: -4px; right: -4px; height: 2px; margin-bottom: -1px;" : "top: -4px; bottom: -4px; width: 2px; margin-left: -1px;")}
`;

const Value = styled.span`
  font-size: ${fitText(15)};
  font-variant-numeric: tabular-nums;
  /* Monospace numbers, unless the widget has a font of its own. */
  font-family: var(--widget-font, ${MONO_FAMILY});
  white-space: nowrap;
`;

/** The number on the label's line: in the label's size, color and font, with even-width digits. */
const HeaderValue = styled(Sub)`
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
`;

const Inside = styled(Value)`
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: ${fitText(12)};
  font-weight: 700;
  text-shadow: 0 0 3px #000, 0 0 3px #000;
`;

/** The mask that draws the pattern, across the track's direction. */
function patternMask(pattern: Pattern, vertical: boolean): string | undefined {
  if (pattern === "lines") return `repeating-linear-gradient(${vertical ? "0deg" : "90deg"}, #000 0 3px, transparent 3px 6px)`;
  if (pattern === "checker") return "repeating-conic-gradient(#000 0 25%, transparent 0 50%) 0 0 / 6px 6px";
  return undefined;
}

const clampPercent = (p: number) => Math.min(50, Math.max(0, Number.isFinite(p) ? p : 0));

/** The track's colors from where the fill starts: the start cap, the body, the end cap. */
export function trackGradient(direction: string, startCap: GaugeCap | undefined, endCap: GaugeCap | undefined): string {
  const s = startCap ? clampPercent(startCap.percent) : 0;
  const e = endCap ? 100 - clampPercent(endCap.percent) : 100;
  const stops = [startCap ? `${startCap.color} 0 ${s}%` : null, `var(--widget-color) ${s}% ${e}%`, endCap ? `${endCap.color} ${e}% 100%` : null].filter(Boolean);
  return `linear-gradient(${direction}, ${stops.join(", ")})`;
}

function GaugeView({ widget, resolved }: RendererProps<Gauge, GaugeResolved>) {
  const smooth = widget.smooth !== false;
  const value = useThrottled(resolved.value, smooth ? NUMBER_INTERVAL_MS : 0);
  const vertical = widget.orientation === "vertical";
  const reverse = widget.reverse ?? false;
  const f = resolved.fraction ?? 0;
  const empty = `${(1 - f) * 100}%`;
  const direction = vertical ? (reverse ? "to bottom" : "to top") : reverse ? "to left" : "to right";
  // The filled part shows; the rest is clipped away from the far end.
  const clip = vertical ? (reverse ? `inset(0 0 ${empty} 0)` : `inset(${empty} 0 0 0)`) : reverse ? `inset(0 0 0 ${empty})` : `inset(0 ${empty} 0 0)`;
  const mask = patternMask(widget.pattern ?? "lines", vertical);
  const paint: CSSProperties = { background: trackGradient(direction, widget.startCap, widget.endCap), mask, WebkitMask: mask };
  const glide = smooth ? `${GLIDE_MS}ms linear` : "0s";
  const side = vertical ? (reverse ? "top" : "bottom") : reverse ? "right" : "left";
  const chosen = widget.showValue ?? "none";
  // On the label's line only across; a vertical gauge shows it at the end instead.
  const showValue = chosen === "label" && vertical ? "end" : chosen;
  const header = showValue === "label" && value !== undefined;
  return (
    <Box vertical={vertical}>
      {header ? (
        <Header data-centered={!resolved.label || undefined}>
          {resolved.label && <Sub>{resolved.label}</Sub>}
          <HeaderValue>{value}</HeaderValue>
        </Header>
      ) : (
        resolved.label && <Sub>{resolved.label}</Sub>
      )}
      <Line vertical={vertical}>
        <Track vertical={vertical} aria-hidden>
          <Layer style={{ ...paint, opacity: 0.22 }} />
          <Layer style={{ ...paint, clipPath: clip, transition: `clip-path ${glide}` }} />
          {widget.marker && resolved.fraction !== undefined && <Marker vertical={vertical} style={{ [side]: `${f * 100}%`, transition: `${side} ${glide}` }} />}
          {showValue === "inside" && value !== undefined && <Inside>{value}</Inside>}
        </Track>
        {showValue === "end" && value !== undefined && <Value>{value}</Value>}
      </Line>
    </Box>
  );
}

const ORIENTATIONS: Option<Gauge["orientation"]>[] = [
  { value: "horizontal", label: "Horizontal" },
  { value: "vertical", label: "Vertical" },
];
const PATTERNS: Option<Pattern>[] = [
  { value: "lines", label: "Lines" },
  { value: "checker", label: "Checker squares" },
  { value: "solid", label: "Solid" },
];
const SHOW_VALUE: Option<NonNullable<Gauge["showValue"]>>[] = [
  { value: "none", label: "No number" },
  { value: "inside", label: "On the track" },
  { value: "end", label: "After the track" },
  { value: "label", label: "On the label's line" },
];

const DEFAULT_CAPS = { startCap: { color: "#3dd68c", percent: 10 }, endCap: { color: "#f85149", percent: 15 } } as const;

interface CapProps {
  title: string;
  cap: GaugeCap | undefined;
  fallback: GaugeCap;
  theme?: Record<string, string>;
  onChange: (cap: GaugeCap | undefined) => void;
}

function CapSection({ title, cap, fallback, theme, onChange }: CapProps) {
  return (
    <PanelSection>
      <h3>{title}</h3>
      <CheckField checked={cap !== undefined} onChange={(on) => onChange(on ? { ...fallback } : undefined)} label="Use a colored cap" />
      {cap && (
        <>
          <ColorRow label="Color" value={cap.color} onChange={(color) => onChange({ ...cap, color: color ?? fallback.color })} theme={theme} defaultLabel="Default" defaultColor={fallback.color} />
          <Row label="Length (%)">{(id) => <NumberField id={id} value={cap.percent} onChange={(percent) => onChange({ ...cap, percent: percent ?? fallback.percent })} min={1} max={50} integer />}</Row>
        </>
      )}
    </PanelSection>
  );
}

function GaugeData({ widget, ctx, theme, onPatch }: EditorProps<Gauge>) {
  return (
    <>
      <ValueSection value={widget.value} onChange={(value, field) => onPatch({ value }, field)} ctx={ctx} theme={theme} ranged />
      <ColorRulesFields
        title="Body color by condition"
        hint="Checked in order: the first rule that matches colors the body, before the zones and the Body color (Look tab). The caps and texts keep theirs."
        rules={widget.colorWhen}
        newColor={themeRef("rejected")}
        ctx={ctx}
        theme={theme}
        onChange={(colorWhen, field) => onPatch({ colorWhen }, `colorWhen.${field}`)}
      />
    </>
  );
}

/** The number's place as the editor offers it: a vertical gauge shows "On the label's line" at the end. */
function showValueChoice(widget: Gauge): NonNullable<Gauge["showValue"]> {
  const chosen = widget.showValue ?? "none";
  return chosen === "label" && widget.orientation === "vertical" ? "end" : chosen;
}

function GaugeLook({ widget, ctx, theme, onPatch }: EditorProps<Gauge>) {
  return (
    <>
      <PanelSection>
        <h3>Gauge</h3>
        <TemplateRow label="Label" value={widget.label} onChange={(label) => onPatch({ label }, "label")} placeholder="e.g. FUEL" ctx={ctx} binding={widget.value} />
        <Row label="Direction">{(id) => <SelectField id={id} value={widget.orientation} options={ORIENTATIONS} onChange={(orientation) => onPatch({ orientation }, "orientation")} />}</Row>
        <Row label="Pattern">{(id) => <SelectField id={id} value={widget.pattern ?? "lines"} options={PATTERNS} onChange={(pattern) => onPatch({ pattern }, "pattern")} />}</Row>
        <CheckField checked={widget.marker ?? false} onChange={(on) => onPatch({ marker: on || undefined }, "marker")} label="Line at the value" />
        <Row label="Number">{(id) => <SelectField id={id} value={showValueChoice(widget)} options={widget.orientation === "vertical" ? SHOW_VALUE.filter((o) => o.value !== "label") : SHOW_VALUE} onChange={(showValue) => onPatch({ showValue: showValue === "none" ? undefined : showValue }, "showValue")} />}</Row>
        <CheckField checked={widget.reverse ?? false} onChange={(on) => onPatch({ reverse: on || undefined }, "reverse")} label="Fill from the other end" />
        <SmoothField value={widget.smooth} onChange={(smooth) => onPatch({ smooth }, "smooth")} label="Smooth changes (glide between values, calm the number)" />
        <ColorRow label="Body" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Active" defaultColor={themeRef("active")} />
        <Hint>Color rules and zones (Data tab) color the body while they apply.</Hint>
      </PanelSection>
      <CapSection title="Start cap (where the fill begins)" cap={widget.startCap} fallback={DEFAULT_CAPS.startCap} theme={theme} onChange={(startCap) => onPatch({ startCap }, "startCap")} />
      <CapSection title="End cap" cap={widget.endCap} fallback={DEFAULT_CAPS.endCap} theme={theme} onChange={(endCap) => onPatch({ endCap }, "endCap")} />
    </>
  );
}

/** Older shapes: the bar's `segments` (normalize.ts sets the bar's pattern) and the dial gauge's options. */
function upgrade(raw: Record<string, unknown>): Record<string, unknown> {
  const next = { ...raw, orientation: raw.orientation === "vertical" ? "vertical" : "horizontal" };
  for (const key of ["segments", "look", "sweep", "ticks"]) delete (next as Record<string, unknown>)[key];
  return next;
}

/** A value as a fill along a patterned track. */
export const gaugeKind = defineKind<Gauge, GaugeResolved>({
  kind: "gauge",
  label: "Gauge",
  hint: "A value as a fill along a track",
  group: "readouts",
  square: false,
  text: "sans",
  size: { w: 3, h: 1 },
  required: { orientation: "horizontal" },
  create: () => ({ orientation: "horizontal", pattern: "lines", marker: true }),
  name: (w) => w.label,
  resolve: (w, ctx, o) => {
    const v = boundValue(w.value, ctx);
    return {
      ...base("idle", o, { color: ruleColor(w.colorWhen, ctx) ?? v?.zoneColor ?? w.color ?? themeRef("active") }),
      label: w.label === undefined ? undefined : renderTemplate(w.label, ctx, w.value),
      value: v?.text,
      fraction: v?.fraction,
    };
  },
  Renderer: GaugeView,
  LookEditor: GaugeLook,
  DataEditor: GaugeData,
  upgrade,
});
