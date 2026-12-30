import styled from "@emotion/styled";
import { iconGlyph, iconImages } from "../layout/icons";
import { severityOf, type Severity } from "../layout/severity";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { Vital, VitalIndicator } from "../layout/types";
import { toNumber } from "../layout/values";
import { hasLevel } from "./glyphs";
import { forcedSeverity, upgradeGlyph, SEVERITY_DEFAULTS, SEVERITY_STATE, SEVERITY_STATE_LABELS, SEVERITY_STATES } from "./indicator";
import { base, defineKind, type RendererProps, type Resolved } from "./kind";
import { Art, fitPx, fitText, hasIcon } from "./parts";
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
/** The arc opens at the bottom. The circle empties clockwise from the top, as on the game's HUD. */
const ARC = { from: -140, to: 140 };
const CIRCLE = { from: 0, to: 360, reverse: true };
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
export function indicatorOf(w: Vital): VitalIndicator | undefined {
  return w.indicator === "glyph" && !hasLevel(iconGlyph(w.icon)) ? undefined : w.indicator;
}

/** The indicator on the tile: none without a range to fill (a yes/no value). */
function drawnIndicator(w: Vital): VitalIndicator | undefined {
  return w.value?.range ? indicatorOf(w) : undefined;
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
  images: iconImages,
  upgrade,
});
