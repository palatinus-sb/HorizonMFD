import styled from "@emotion/styled";
import type { CSSProperties } from "react";
import { shipReading, type ShipReading } from "../layout/hits";
import { iconImages } from "../layout/icons";
import { severityOf, type Severity } from "../layout/severity";
import { themeRef } from "../layout/theme";
import type { Shield, ValueRef } from "../layout/types";
import { readValue, toNumber, type ValueContext } from "../layout/values";
import { SEVERITY_DEFAULTS, upgradeGlyph } from "./indicator";
import { base, defineKind, INFO, type RendererProps, type Resolved } from "./kind";
import { Art, fitPx, fitText } from "./parts";
import { hitFlash, Rings, splitRing } from "./ring";
import { useHits } from "./useHits";
import { useThrottled } from "./useThrottled";
import { boundValue } from "./value";

// The ship's shields, after the game's shield display: a ship from above with an arc per face
// around it (front at the top), each filled from its middle by that face's strength. The numbers by
// the arcs are the shields; the ship and the number under it are the hull. What is hit flashes.

const NUMBER_INTERVAL_MS = 200;
/** Degrees between the faces' arcs. */
const GAP = 8;

/** The ship's shield strengths: a number per face, as many as its shields have. */
const FACES: ValueRef = { section: "vehicle", path: "state.shields.faces" };
const HULL: ValueRef = { section: "vehicle", path: "state.health" };
/** The arcs drawn (dim) while the game sends no faces. */
const NO_FACES = 4;

/**
 * The game lists four faces as front, back, left and right: their places around the ring, clockwise
 * from the front (splitRing). One goes all round, two are front and back; any other number goes clockwise as listed.
 */
const FOUR_PLACES = [0, 2, 3, 1];

/** Each face's arc, in the order the game lists them. */
export function faceArcs(count: number): { from: number; to: number }[] {
  const parts = splitRing(count, count === 1 ? 0 : GAP);
  return count === 4 ? FOUR_PLACES.map((place) => parts[place]) : parts;
}

/** What a face reads from empty to full, unless the widget sets its own range. */
export const DEFAULT_RANGE = { min: 0, max: 1 };

interface FaceResolved {
  /** 0–1; undefined without a value. */
  fraction?: number;
  severity: Severity;
  color: string;
  /** Its strength in %, without the sign: there are up to four in the ring. */
  text?: string;
}

interface HullResolved {
  text: string;
  color: string;
}

interface ShieldResolved extends Resolved {
  faces: FaceResolved[];
  level?: string;
  /** Undefined without a value, or when it isn't shown. */
  hull?: HullResolved;
  /** What hits are told by; undefined when they don't show. */
  reading?: ShipReading;
  /** No face has a value (no ship, or no shields). */
  missing: boolean;
}

const Box = styled.div`
  position: absolute;
  inset: ${fitPx(4)};
  container-type: size;
  display: grid;
  place-items: center;
  transition: opacity 0.2s;

  &[data-missing="true"] {
    opacity: 0.4;
  }
`;

const Center = styled.div`
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: ${fitPx(2)};
  pointer-events: none;

  /* Clear of the back face's number. */
  &[data-raised="true"] {
    bottom: calc(min(100cqw, 100cqh) * 0.07);
  }

  & > [data-glyph] {
    width: calc(min(100cqw, 100cqh) * 0.4);
    height: calc(min(100cqw, 100cqh) * 0.4);
    color: color-mix(in srgb, var(--widget-color) 55%, var(--theme-text));
  }
  & > [data-hit="true"] {
    ${hitFlash}
  }
`;

/** The ring's diameter. */
const RING = "min(100cqw, 100cqh)";

/** Never so large that the numbers reach each other or the ship: `--fit` is their most, of the ring's diameter. */
const Figure = styled.span`
  font-size: min(${fitText(13)}, ${RING} * var(--fit));
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
  white-space: nowrap;

  &[data-hit="true"] {
    ${hitFlash}
  }
`;

const FaceFigure = styled(Figure)`
  position: absolute;
  transform: translate(-50%, -50%);
`;

/** How far from the middle a number stands, of the ring's diameter: less to the sides, as numbers are wider than tall. */
const NUMBER_X = 0.31;
const NUMBER_Y = 0.36;
const FACE_FIT = 0.1;
const SINGLE_FIT = 0.13;

/** Where the number of an arc stands: inside the ring, at the arc's middle. */
function besideArc({ from, to }: { from: number; to: number }): CSSProperties {
  const angle = (((from + to) / 2) * Math.PI) / 180;
  return { left: `calc(50% + ${RING} * ${(Math.sin(angle) * NUMBER_X).toFixed(3)})`, top: `calc(50% - ${RING} * ${(Math.cos(angle) * NUMBER_Y).toFixed(3)})` };
}

interface NumberProps {
  text: string;
  color: string;
  hit: boolean;
  /** The most of the ring's diameter its text is tall. */
  fit: number;
}

const figureProps = ({ color, hit, fit }: Omit<NumberProps, "text">) => ({ "data-hit": hit || undefined, style: { color, "--fit": fit } as CSSProperties });

function FaceNumber({ text, at, ...look }: NumberProps & { at: CSSProperties }) {
  const shown = useThrottled(text, NUMBER_INTERVAL_MS);
  const { style, ...rest } = figureProps(look);
  return (
    <FaceFigure {...rest} style={{ ...style, ...at }}>
      {shown}
    </FaceFigure>
  );
}

function HullNumber({ text, ...look }: NumberProps) {
  const shown = useThrottled(text, NUMBER_INTERVAL_MS);
  return <Figure {...figureProps(look)}>{shown}</Figure>;
}

function ShieldView({ widget, resolved }: RendererProps<Shield, ShieldResolved>) {
  const { faces, level, hull, missing } = resolved;
  const hits = useHits(resolved.reading);
  const hitColor = widget.warningColor ?? SEVERITY_DEFAULTS.warning;
  const places = faceArcs(faces.length);
  const arcs = places.map((p, i) => ({ ...p, fraction: faces[i].fraction ?? 0, color: faces[i].color, centered: true, flash: hits.has(i) ? hitColor : undefined }));
  const hullHit = hits.has("hull");
  // One face all round (or none) has the overall number, at the top; several have their own.
  const single = faces.length === 1 || missing;
  const numbers = single ? [level] : faces.map((face) => face.text);
  return (
    <Box data-missing={missing || undefined}>
      <Rings lines={[{ radius: 45, width: 6, track: 0.22, arcs }]} />
      <Center data-raised={(hull && !single) || undefined}>
        <div data-glyph data-hit={hullHit || undefined} style={hull && { color: hullHit ? hitColor : hull.color }}>
          <Art icon={widget.icon} />
        </div>
        {hull && <HullNumber text={hull.text} color={hullHit ? hitColor : hull.color} hit={hullHit} fit={single ? SINGLE_FIT : FACE_FIT} />}
      </Center>
      {widget.showLevel !== false &&
        numbers.map((text, i) => text !== undefined && <FaceNumber key={i} text={text} at={besideArc(places[i])} color={hits.has(i) ? hitColor : faces[i].color} hit={hits.has(i)} fit={single ? SINGLE_FIT : FACE_FIT} />)}
    </Box>
  );
}

/** How bad a strength (0–1) is, and its color; `sound` is that of a good one. */
function conditionOf(w: Shield, fraction: number | undefined, sound: string): { severity: Severity; color: string } {
  const severity = severityOf(fraction === undefined ? undefined : fraction * 100, { cautionBelow: w.cautionBelow, warningBelow: w.warningBelow });
  return { severity, color: severityColor(w, severity) ?? sound };
}

function severityColor(w: Shield, severity: Severity): string | undefined {
  if (severity === "warning" || severity === "critical") return w.warningColor ?? SEVERITY_DEFAULTS.warning;
  if (severity === "caution") return w.cautionColor ?? SEVERITY_DEFAULTS.caution;
  return undefined;
}

const percent = (fraction: number) => String(Math.round(fraction * 100));

/** The hull's health, 0–1. */
function hullOf(ctx: ValueContext): number | undefined {
  const raw = toNumber(readValue(ctx, HULL).value);
  return raw === undefined ? undefined : Math.min(1, Math.max(0, raw));
}

/** Each face the game sends: its strength, 0–1 of the range, and how bad that is. Without any, NO_FACES empty ones. */
export function resolveFaces(w: Shield, ctx: ValueContext): FaceResolved[] {
  const { min, max } = w.faceRange ?? DEFAULT_RANGE;
  const sent = readValue(ctx, FACES).value;
  const faces: unknown[] = Array.isArray(sent) && sent.length > 0 ? sent : new Array(NO_FACES).fill(undefined);
  return faces.map((face) => {
    const raw = toNumber(face);
    const fraction = raw === undefined || max <= min ? undefined : Math.min(1, Math.max(0, (raw - min) / (max - min)));
    return { fraction, ...conditionOf(w, fraction, w.color ?? INFO), text: fraction === undefined ? undefined : percent(fraction) };
  });
}

/** The ship's shields and hull: an arc per face around a ship glyph. */
export const shieldKind = defineKind<Shield, ShieldResolved>({
  kind: "shield",
  label: "Shields",
  hint: "Shields per face and the hull, flashing when hit",
  group: "status",
  text: "sans",
  size: { w: 2, h: 2 },
  create: () => ({
    icon: { glyph: "ship" },
    level: { section: "vehicle", path: "state.shields.level", format: { decimals: 0, scale: 100, unit: "%" } },
    cautionBelow: 50,
    warningBelow: 25,
  }),
  name: () => "Shields",
  resolve: (w, ctx, o) => {
    const faces = resolveFaces(w, ctx);
    const level = boundValue(w.level, ctx);
    const hull = hullOf(ctx);
    return {
      ...base("idle", o, { color: w.color ?? INFO }),
      faces,
      level: level?.text,
      hull: hull === undefined || w.showHull === false ? undefined : { text: `${percent(hull)}%`, color: conditionOf(w, hull, w.hullColor ?? themeRef("success")).color },
      reading:
        w.flashHits === false || o.forced
          ? undefined
          : shipReading(
              ctx,
              w.showHull === false ? undefined : hull,
              faces.map((f) => f.fraction),
            ),
      missing: faces.every((f) => f.fraction === undefined),
    };
  },
  Renderer: ShieldView,
  images: iconImages,
  // The number of faces and their fields used to be set by hand; now the game's list says.
  upgrade: (raw) => {
    const { facings: _facings, faces: _faces, ...rest } = upgradeGlyph(raw);
    return rest;
  },
});
