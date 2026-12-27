import styled from "@emotion/styled";
import { iconImages } from "../layout/icons";
import { severityOf, type Severity } from "../layout/severity";
import { themeRef } from "../layout/theme";
import type { Shield, ValueRef } from "../layout/types";
import { readValue, toNumber, type ValueContext } from "../layout/values";
import { SEVERITY_DEFAULTS, upgradeGlyph } from "./indicator";
import { base, defineKind, type RendererProps, type Resolved } from "./kind";
import { Art, fitPx, fitText } from "./parts";
import { Rings, splitRing } from "./ring";
import { useThrottled } from "./useThrottled";
import { boundValue } from "./value";

// The ship's shields, after the game's shield display: a ship from above with an arc per face
// around it (front at the top), each filled from its middle by that face's strength.

const NUMBER_INTERVAL_MS = 200;
/** Degrees between the faces' arcs. */
const GAP = 8;

/** The ship's shield strengths: a number per face, as many as its shields have. */
const FACES: ValueRef = { section: "vehicle", path: "state.shields.faces" };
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
}

interface ShieldResolved extends Resolved {
  faces: FaceResolved[];
  level?: string;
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

  & > [data-glyph] {
    width: calc(min(100cqw, 100cqh) * 0.4);
    height: calc(min(100cqw, 100cqh) * 0.4);
    color: color-mix(in srgb, var(--widget-color) 55%, var(--theme-text));
  }
`;

const Level = styled.span`
  font-size: ${fitText(13)};
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--theme-text);
  white-space: nowrap;
`;

function ShieldView({ widget, resolved }: RendererProps<Shield, ShieldResolved>) {
  const level = useThrottled(resolved.level, NUMBER_INTERVAL_MS);
  const arcs = faceArcs(resolved.faces.length).map((p, i) => ({ ...p, fraction: resolved.faces[i].fraction ?? 0, color: resolved.faces[i].color, centered: true }));
  return (
    <Box data-missing={resolved.missing || undefined}>
      <Rings lines={[{ radius: 45, width: 6, track: 0.22, arcs }]} />
      <Center>
        <div data-glyph>
          <Art icon={widget.icon} />
        </div>
        {widget.showLevel !== false && level !== undefined && <Level>{level}</Level>}
      </Center>
    </Box>
  );
}

function faceColor(w: Shield, severity: Severity): string {
  if (severity === "warning" || severity === "critical") return w.warningColor ?? SEVERITY_DEFAULTS.warning;
  if (severity === "caution") return w.cautionColor ?? SEVERITY_DEFAULTS.caution;
  return w.color ?? themeRef("standby");
}

/** Each face the game sends: its strength, 0–1 of the range, and how bad that is. Without any, NO_FACES empty ones. */
export function resolveFaces(w: Shield, ctx: ValueContext): FaceResolved[] {
  const { min, max } = w.faceRange ?? DEFAULT_RANGE;
  const sent = readValue(ctx, FACES).value;
  const faces: unknown[] = Array.isArray(sent) && sent.length > 0 ? sent : new Array(NO_FACES).fill(undefined);
  return faces.map((face) => {
    const raw = toNumber(face);
    const fraction = raw === undefined || max <= min ? undefined : Math.min(1, Math.max(0, (raw - min) / (max - min)));
    const severity = severityOf(fraction === undefined ? undefined : fraction * 100, { cautionBelow: w.cautionBelow, warningBelow: w.warningBelow });
    return { fraction, severity, color: faceColor(w, severity) };
  });
}

/** The ship's shields: an arc per face around a ship glyph. */
export const shieldKind = defineKind<Shield, ShieldResolved>({
  kind: "shield",
  label: "Shields",
  hint: "Shield strength per face around the ship",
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
    return {
      ...base("idle", o, { color: w.color ?? themeRef("standby") }),
      faces,
      level: level?.text,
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
