import styled from "@emotion/styled";
import { iconGlyph, iconImage } from "../layout/icons";
import { severityOf, type Severity } from "../layout/severity";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { DataBinding, Vital, VitalIndicator } from "../layout/types";
import { toNumber } from "../layout/values";
import { CheckField, Hint, PanelSection, Row, SelectField, type Option } from "../editor/controls";
import { ColorRow, TemplateRow, ValueSection } from "../editor/fields";
import { fieldAt } from "../editor/schema";
import { useSchema } from "../editor/useServerData";
import { IconField } from "../editor/IconField";
import { hasLevel } from "./glyphs";
import { Art, forcedSeverity, hasIcon, upgradeGlyph, SEVERITY_DEFAULTS, SEVERITY_STATE, SEVERITY_STATE_LABELS, SEVERITY_STATES, ThresholdSection } from "./indicator";
import { base, defineKind, type EditorProps, type RendererProps, type Resolved } from "./kind";
import { fitPx, fitText } from "./parts";
import { Rings } from "./ring";
import { useThrottled } from "./useThrottled";
import { boundValue } from "./value";
import { presetPatch, VITAL_PRESETS, VITAL_VARIANTS } from "./vitalPresets";

// A character stat tile, after the suit's status tiles: an icon over the value. The value's range
// can show as an arc open at the bottom, a full circle from the top, a bar along the right edge, or
// the gauge drawn in the icon (a thermometer). A caution turns it amber, a warning red, and critical
// fills the plate red.

/** The number changes at most ~5 times a second, so the digits stay readable. */
const NUMBER_INTERVAL_MS = 200;
/** The arc opens at the bottom; the circle starts at the top. */
const ARC = { from: -140, to: 140 };
const CIRCLE = { from: 0, to: 360 };
/** The fill glides between values, as the rings' does. */
const GLIDE_MS = 150;

interface VitalResolved extends Resolved {
  severity: Severity;
  /** No value from the game (e.g. not spawned). */
  missing: boolean;
  label: string;
  sublabel?: string;
  /** 0–1 of the value's range, with an indicator and a usable range. */
  fraction?: number;
}

/** The plate's own dark gradient. */
const PLATE_TOP = "color-mix(in srgb, var(--theme-background) 80%, #1b2430)";
const PLATE_BOTTOM = "color-mix(in srgb, var(--theme-background) 90%, black)";

const Plate = styled.div`
  position: absolute;
  inset: ${fitPx(3)};
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: ${fitPx(2)};
  box-sizing: border-box;
  padding: ${fitPx(6)} ${fitPx(4)} ${fitPx(5)};
  overflow: hidden;
  border: 1px solid transparent;
  border-radius: 6px;
  color: var(--widget-color);
  line-height: 1.1;
  text-align: center;
  transition: background 0.2s, color 0.2s, opacity 0.2s;

  &[data-plate="true"] {
    border-color: color-mix(in srgb, var(--theme-frame) 70%, transparent);
    background: linear-gradient(180deg, ${PLATE_TOP}, ${PLATE_BOTTOM});
    box-shadow: 0 2px 0 rgb(0 0 0 / 0.5);
  }
  &[data-plate="true"][data-severity="critical"] {
    --critical-top: ${PLATE_TOP};
  }
  &[data-missing="true"] {
    opacity: 0.45;
  }
  /* Critical: the red rises from the bottom of the plate and glows softly; the glyph and text turn white. */
  &[data-severity="critical"] {
    border-color: color-mix(in srgb, var(--widget-color) 55%, var(--theme-frame));
    background: linear-gradient(
      180deg,
      var(--critical-top) 0%,
      color-mix(in srgb, var(--widget-color) 18%, var(--theme-background)) 35%,
      color-mix(in srgb, var(--widget-color) 48%, var(--theme-background)) 70%,
      color-mix(in srgb, var(--widget-color) 75%, black) 100%
    );
    box-shadow: 0 2px 0 rgb(0 0 0 / 0.5), inset 0 -0.9em 1.4em -0.5em color-mix(in srgb, var(--widget-color) 55%, transparent), 0 0 0.7em -0.2em color-mix(in srgb, var(--widget-color) 45%, transparent);
    color: white;
    --critical-top: transparent;
    text-shadow: 0 0 4px color-mix(in srgb, var(--widget-color) 60%, black);
  }
`;

/** The picture's box: the ring fills its square, the glyph sits inside. */
const ArtBox = styled.div`
  position: relative;
  flex: 1 1 0;
  align-self: stretch;
  min-height: 0;
  container-type: size;
  display: grid;
  place-items: center;

  & > [data-glyph] {
    position: relative;
    width: calc(min(100cqw, 100cqh) * 0.82);
    height: calc(min(100cqw, 100cqh) * 0.82);
  }
  &[data-ringed="true"] > [data-glyph] {
    width: calc(min(100cqw, 100cqh) * 0.52);
    height: calc(min(100cqw, 100cqh) * 0.52);
  }
`;

/** The value inside the glyph (a badge's number): sized with the glyph, centered on its middle. */
const Inside = styled.span`
  position: absolute;
  left: 50%;
  top: 47%;
  transform: translate(-50%, -50%);
  font-size: calc(min(100cqw, 100cqh) * 0.26 * var(--text-scale, 1));
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  white-space: nowrap;
`;

/** The bar along the right edge: a dim track, filled from the bottom. */
const Bar = styled.div`
  position: absolute;
  top: ${fitPx(7)};
  bottom: ${fitPx(7)};
  right: ${fitPx(5)};
  width: ${fitPx(4)};
  border-radius: ${fitPx(2)};
  background: color-mix(in srgb, currentColor 25%, transparent);
  overflow: hidden;

  & > div {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    background: currentColor;
    transition: height ${GLIDE_MS}ms linear;
  }
`;

const Main = styled.span`
  max-width: 100%;
  font-size: ${fitText(15)};
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const Sub = styled.span`
  max-width: 100%;
  font-size: ${fitText(10)};
  letter-spacing: 0.08em;
  opacity: 0.8;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

function VitalView({ widget, resolved }: RendererProps<Vital, VitalResolved>) {
  const label = useThrottled(resolved.label, NUMBER_INTERVAL_MS);
  const indicator = drawnIndicator(widget);
  const ringed = indicator === "arc" || indicator === "circle";
  const hasArt = hasIcon(widget.icon) || ringed;
  const inside = hasArt && widget.valueInside === true;
  const fraction = resolved.fraction ?? 0;
  return (
    <Plate data-plate={widget.plate === true} data-severity={resolved.severity} data-missing={resolved.missing || undefined} style={indicator === "bar" ? { paddingRight: fitPx(12) } : undefined}>
      {hasArt && (
        <ArtBox data-ringed={ringed}>
          {ringed && <Rings lines={[{ radius: 45, width: 7, track: 0.25, arcs: [{ ...(indicator === "arc" ? ARC : CIRCLE), fraction, color: "currentColor" }] }]} />}
          <div data-glyph>
            <Art icon={widget.icon} level={indicator === "glyph" ? fraction : undefined} />
            {inside && label && <Inside>{label}</Inside>}
          </div>
        </ArtBox>
      )}
      {!inside && label && <Main>{label}</Main>}
      {resolved.sublabel && <Sub>{resolved.sublabel}</Sub>}
      {indicator === "bar" && (
        <Bar aria-hidden>
          <div style={{ height: `${fraction * 100}%` }} />
        </Bar>
      )}
    </Plate>
  );
}

/** The indicator it draws: the gauge in the icon only while the icon has one, else none. */
function indicatorOf(w: Vital): VitalIndicator | undefined {
  return w.indicator === "glyph" && !hasLevel(iconGlyph(w.icon)) ? undefined : w.indicator;
}

/** The indicator on the tile: none without a range to fill (a yes/no value). */
function drawnIndicator(w: Vital): VitalIndicator | undefined {
  return w.value?.range ? indicatorOf(w) : undefined;
}

/** Whether the value is a yes/no field, which has no range. */
function useIsBoolean(value: DataBinding | undefined): boolean {
  const { data: schema } = useSchema();
  return value !== undefined && schema !== null && fieldAt(schema, value.section, value.path)?.kind === "boolean";
}

type IndicatorChoice = VitalIndicator | "none";

const INDICATORS: Option<IndicatorChoice>[] = [
  { value: "none", label: "None" },
  { value: "arc", label: "Semi-circle (gauge)" },
  { value: "circle", label: "Full circle" },
  { value: "bar", label: "Bar on the right" },
  { value: "glyph", label: "Thermometer in the icon" },
];

function VitalLook({ widget, ctx, theme, onPatch }: EditorProps<Vital>) {
  // The icon's own gauge only for icons that have one (the thermometers).
  const options = hasLevel(iconGlyph(widget.icon)) ? INDICATORS : INDICATORS.filter((o) => o.value !== "glyph");
  const isBoolean = useIsBoolean(widget.value);
  const onIndicator = (choice: IndicatorChoice) => {
    const indicator = choice === "none" ? undefined : choice;
    // It needs a range to fill: a number without one gets the range the Data tab shows for it.
    const { value } = widget;
    onPatch(indicator && value && !value.range && !isBoolean ? { indicator, value: { ...value, range: { min: 0, max: 100 } } } : { indicator }, "indicator");
  };
  return (
    <>
      <PanelSection>
        <h3>Vital</h3>
        <Row label="Indicator">{(id) => <SelectField id={id} value={indicatorOf(widget) ?? "none"} options={options} onChange={onIndicator} />}</Row>
        <Hint>{isBoolean ? "A yes/no value has no range, so no indicator shows." : "Shows where the value sits in its range (Data tab)."}</Hint>
        <CheckField checked={widget.valueInside ?? false} onChange={(on) => onPatch({ valueInside: on || undefined }, "valueInside")} label="Value inside the icon (e.g. a badge's number)" />
        <TemplateRow label="Value line" value={widget.label} onChange={(label) => onPatch({ label }, "label")} placeholder="{value}" ctx={ctx} binding={widget.value} />
        <TemplateRow label="Second line" value={widget.sublabel} onChange={(sublabel) => onPatch({ sublabel }, "sublabel")} placeholder="optional, e.g. HEALTH" ctx={ctx} binding={widget.value} />
        <CheckField checked={widget.showSublabel !== false} onChange={(on) => onPatch({ showSublabel: on ? undefined : false }, "showSublabel")} label="Show the second line" />
        <CheckField checked={widget.plate ?? false} onChange={(on) => onPatch({ plate: on || undefined }, "plate")} label="Background plate" />
        <Hint>Critical fills the tile red either way.</Hint>
      </PanelSection>
      <PanelSection>
        <h3>Colors</h3>
        <ColorRow label="Normal" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Text" defaultColor={themeRef("text")} />
        <ColorRow label="Caution" value={widget.cautionColor} onChange={(cautionColor) => onPatch({ cautionColor }, "cautionColor")} theme={theme} defaultLabel="Processing" defaultColor={SEVERITY_DEFAULTS.caution} />
        <ColorRow label="Warning" value={widget.warningColor} onChange={(warningColor) => onPatch({ warningColor }, "warningColor")} theme={theme} defaultLabel="Not sent" defaultColor={SEVERITY_DEFAULTS.warning} />
        <ColorRow label="Critical fill" value={widget.criticalColor} onChange={(criticalColor) => onPatch({ criticalColor }, "criticalColor")} theme={theme} defaultLabel="Warning color" defaultColor={widget.warningColor ?? SEVERITY_DEFAULTS.warning} />
      </PanelSection>
      <PanelSection>
        <h3>Icon</h3>
        <IconField value={widget.icon} onChange={(icon) => onPatch({ icon }, "icon")} />
      </PanelSection>
    </>
  );
}

function VitalData({ widget, ctx, theme, onPatch }: EditorProps<Vital>) {
  const isBoolean = useIsBoolean(widget.value);
  const hint = isBoolean
    ? "This field is yes or no: yes counts as 1 and no as 0, so “Warning below 1” warns on no and “Warning above 0” on yes."
    : "In the game's units, before scale (like the range). The worst level is checked first; empty limits are off.";
  return (
    <>
      <ValueSection value={widget.value} onChange={(value, field) => onPatch({ value }, field)} ctx={ctx} theme={theme} ranged booleans zoned={false} />
      <ThresholdSection value={widget} onPatch={(patch, field) => onPatch(patch, field)} hint={hint} />
    </>
  );
}

/** Older shapes: the separate glyph field (upgradeGlyph), and `ring: true` before the indicator styles (the arc). */
function upgrade(raw: Record<string, unknown>): Record<string, unknown> {
  const next = upgradeGlyph(raw);
  if (!("ring" in next)) return next;
  const { ring, ...rest } = next;
  return ring === true && rest.indicator === undefined ? { ...rest, indicator: "arc" } : rest;
}

/** Its color for a severity. */
function colorFor(w: Vital, severity: Severity): string {
  if (severity === "critical") return w.criticalColor ?? w.warningColor ?? SEVERITY_DEFAULTS.warning;
  if (severity === "warning") return w.warningColor ?? SEVERITY_DEFAULTS.warning;
  if (severity === "caution") return w.cautionColor ?? SEVERITY_DEFAULTS.caution;
  return w.color ?? themeRef("text");
}

/** A character stat: a glyph, maybe in a ring, over the value; amber in caution, red in a warning, a red plate when critical. */
export const vitalKind = defineKind<Vital, VitalResolved>({
  kind: "vital",
  label: "Vital",
  hint: "A character stat tile: health, O₂, temperature…",
  group: "status",
  text: "sans",
  size: { w: 1, h: 1 },
  create: () => presetPatch("health"),
  variants: VITAL_VARIANTS,
  name: (w) => (w.preset ? VITAL_PRESETS[w.preset]?.label : undefined) ?? w.sublabel,
  resolve: (w, ctx, o) => {
    const v = boundValue(w.value, ctx);
    const missing = v === undefined || v.raw === undefined;
    const severity = forcedSeverity(o.forced) ?? severityOf(toNumber(v?.raw), w);
    return {
      ...base(SEVERITY_STATE[severity], o, { color: colorFor(w, severity) }),
      severity,
      missing: missing && !o.forced,
      label: renderTemplate(w.label ?? "{value}", ctx, w.value),
      sublabel: w.sublabel === undefined || w.showSublabel === false ? undefined : renderTemplate(w.sublabel, ctx, w.value),
      fraction: drawnIndicator(w) ? (o.forced && v?.fraction === undefined ? 0.65 : v?.fraction) : undefined,
    };
  },
  states: SEVERITY_STATES,
  stateLabels: SEVERITY_STATE_LABELS,
  Renderer: VitalView,
  LookEditor: VitalLook,
  DataEditor: VitalData,
  images: (w) => {
    const image = iconImage(w.icon);
    return image ? [image] : [];
  },
  upgrade,
});
