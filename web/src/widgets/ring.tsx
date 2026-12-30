import { css, keyframes } from "@emotion/react";
import styled from "@emotion/styled";

// Arcs on a ring, for the indicators (shield faces, the quantum drive, a vital's range): each
// draws a dim track and, over it, a bright part filled by its fraction. Angles are degrees
// clockwise from the top. Drawn in a 100 × 100 box that keeps square in its parent.

/** The fill glides between values (telemetry arrives ~10 times a second), as the gauge's does. */
const GLIDE_MS = 150;

const blink = keyframes`
  0%, 49% { opacity: 1; }
  50%, 100% { opacity: 0.15; }
`;

/** For what was just hit. 2.5 flashes a second: more than 3 can harm people with photosensitive epilepsy. */
export const hitFlash = css`
  animation: ${blink} 400ms linear infinite;

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }
`;

export interface Arc {
  /** Degrees clockwise from the top. */
  from: number;
  to: number;
  /** 0–1; undefined: only the track. */
  fraction?: number;
  /** Default: the widget's color. */
  color?: string;
  /** Fill from the middle of the arc out to both ends, instead of from its start. */
  centered?: boolean;
  /** Fill from the end of the arc back toward its start. */
  reverse?: boolean;
  /** Flashes the whole arc in this color. */
  flash?: string;
}

/** Where an arc's fill grows from. */
export type FillFrom = "start" | "middle" | "end";

export interface RingLine {
  /** In the 100 × 100 box. */
  radius: number;
  width: number;
  arcs: Arc[];
  /** The track's opacity. Default 0.2. */
  track?: number;
}

const Svg = styled.svg`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;

  & path {
    fill: none;
    stroke-linecap: butt;
  }
  & path[data-fill] {
    transition: stroke-dasharray ${GLIDE_MS}ms linear, stroke-dashoffset ${GLIDE_MS}ms linear, stroke 0.2s;
  }
  & path[data-flash] {
    ${hitFlash}
  }
`;

const point = (r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${(50 + r * Math.cos(a)).toFixed(3)} ${(50 + r * Math.sin(a)).toFixed(3)}`;
};

/** Degrees a whole turn goes past its start at both ends: ends that only meet leave a hairline between them. */
const OVERLAP = 0.25;

/** The SVG path of an arc; a whole turn is drawn as two halves that overlap where they close. */
export function arcPath(r: number, from: number, to: number): string {
  const sweep = Math.min(360, Math.max(0, to - from));
  if (sweep >= 359.99) {
    const half = `A ${r} ${r} 0 1 1`;
    return `M ${point(r, from - OVERLAP)} ${half} ${point(r, from + 180)} ${half} ${point(r, from + 360 + OVERLAP)}`;
  }
  return `M ${point(r, from)} A ${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${point(r, to)}`;
}

/** The dash pattern that shows `fraction` of an arc (its path length is 1). */
export function arcDash(fraction: number, from: FillFrom = "start"): { strokeDasharray: string; strokeDashoffset: number } {
  const f = Math.min(1, Math.max(0, fraction));
  const offset = from === "middle" ? -(1 - f) / 2 : from === "end" ? -(1 - f) : 0;
  return { strokeDasharray: `${f} 2`, strokeDashoffset: offset };
}

const fillFrom = (arc: Arc): FillFrom => (arc.centered ? "middle" : arc.reverse ? "end" : "start");

/**
 * One or more concentric rings of arcs, filling (and centered in) the parent's square. `cover`: as big
 * as the parent's long side instead, for arcs that leave the parts past its short side empty.
 */
export function Rings({ lines, cover = false }: { lines: RingLine[]; cover?: boolean }) {
  return (
    <Svg viewBox="0 0 100 100" preserveAspectRatio={cover ? "xMidYMid slice" : "xMidYMid meet"} aria-hidden>
      {lines.map((line, l) =>
        line.arcs.map((arc, i) => {
          const d = arcPath(line.radius, arc.from, arc.to);
          const color = arc.color ?? "var(--widget-color)";
          return (
            <g key={`${l}-${i}`}>
              <path d={d} stroke={color} strokeWidth={line.width} opacity={line.track ?? 0.2} />
              {arc.fraction !== undefined && <path data-fill d={d} pathLength={1} stroke={color} strokeWidth={line.width} style={arcDash(arc.fraction, fillFrom(arc))} />}
              {arc.flash !== undefined && <path data-flash d={d} stroke={arc.flash} strokeWidth={line.width} />}
            </g>
          );
        }),
      )}
    </Svg>
  );
}

/** Arcs that split a ring into `count` equal parts with `gap` degrees between them, the first centered on `start`. */
export function splitRing(count: number, gap: number, start = 0): { from: number; to: number }[] {
  if (count <= 1) return [{ from: start - 180, to: start + 180 }];
  const size = 360 / count;
  return Array.from({ length: count }, (_, i) => {
    const middle = start + i * size;
    return { from: middle - size / 2 + gap / 2, to: middle + size / 2 - gap / 2 };
  });
}
