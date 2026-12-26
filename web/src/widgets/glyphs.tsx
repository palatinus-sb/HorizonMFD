import styled from "@emotion/styled";
import type { ReactNode } from "react";
import type { GlyphName } from "../layout/types";

// The built-in icons: simple one-color drawings in the text color (currentColor), on a 24 × 24
// grid, after the game's own HUD icons. Any widget icon can be one (IconRef { glyph }) instead of
// an uploaded image.

/** A point at radius r and angle deg (0 at the top, clockwise) around the middle, as "x y". */
function at(r: number, deg: number): string {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${(12 + r * Math.cos(a)).toFixed(2)} ${(12 + r * Math.sin(a)).toFixed(2)}`;
}

/** The three sectors of a radiation sign, between radii 4 and 10. */
function trefoil(): string {
  return [0, 120, 240]
    .map((c) => `M ${at(3.6, c - 30)} L ${at(10, c - 30)} A 10 10 0 0 1 ${at(10, c + 30)} L ${at(3.6, c + 30)} A 3.6 3.6 0 0 0 ${at(3.6, c - 30)} Z`)
    .join(" ");
}

/** Curved fan blades between the hub and the rim, one every 360 / count degrees. */
function fanBlades(count: number): string {
  return Array.from({ length: count }, (_, i) => (i * 360) / count)
    .map((a) => `M ${at(2.6, a)} Q ${at(7.4, a - 4)} ${at(8.6, a + 38)} Q ${at(5.6, a + 44)} ${at(2.6, a + 52)} Z`)
    .join(" ");
}

/** Rays around a hub, long and short in turn: the mining laser's burst. */
function burst(): string {
  return Array.from({ length: 8 }, (_, i) => i * 45)
    .map((a, i) => `M ${at(4.8, a)} L ${at(i % 2 === 0 ? 10 : 8, a)}`)
    .join(" ");
}

/** The right-hand lobe of the lungs (the other is its mirror image), reached by the windpipe's branch. */
const LUNG = "M14.6 8.4C14.6 6.6 15.4 5.6 16.5 5.6 19 5.6 21.6 11.6 21.9 17.2 22 19.6 20.9 20.8 19.3 20.3 17.6 19.7 16.3 18.6 14.9 18.1 14.2 17.8 14 17.3 14 16.6z";

const FIGURE = "M12 2.2a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4zM9.2 7.6h5.6l2.4 6.6-1.6.6-1.6-3.8v10.8h-1.8v-6.4h-.4v6.4H10V11L8.4 14.8l-1.6-.6z";

/** A closed outline from its right half (nose to tail), mirrored about x = 12 for the left, moved down by dy. */
function mirrored(right: Array<[number, number]>, dy = 0): string {
  const left = right
    .slice(1, -1)
    .reverse()
    .map(([x, y]): [number, number] => [24 - x, y]);
  return "M" + [...right, ...left].map(([x, y]) => `${x} ${+(y + dy).toFixed(2)}`).join(" L") + "z";
}

/**
 * The Anvil Arrow from above, nose up, traced from a top view of the ship: a needle nose widening
 * into swept wings, tail fins swept out behind them on two booms, and the engine between the booms.
 * Drawn 15% wider than the real ship, with tail fins a fifth smaller, and moved down so its box is
 * centered.
 */
const SHIP = mirrored(
  [
    [12, 0],
    [12.52, 0.7],
    [13.26, 3.35],
    [19.9, 15.75],
    [19.9, 16.9],
    [17.63, 14.75],
    [15.46, 15.5],
    [15.46, 15.98],
    [17.62, 18.82],
    [17.67, 20.1],
    [14.59, 17.9],
    [14.59, 15.1],
    [13.09, 13.6],
    [13.09, 15.65],
    [12, 15.65],
  ],
  1.95,
);

/** Three cartridges standing side by side: a rounded bullet over its case. */
const BULLETS = [6.4, 12, 17.6].map((x) => `M${x - 1.9} 14.2V7.1a1.9 1.9 0 0 1 3.8 0v7.1zM${x - 1.9} 15.4h3.8v3.4h-3.8z`).join("");

const LINE = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** A shield with its left half filled and its right half hollow: the whole outline, and the left half's. */
function halfShield(outline: string, left: string, strokeWidth: number): ReactNode {
  return (
    <>
      <path d={outline} {...LINE} strokeWidth={strokeWidth} />
      <path d={left} />
    </>
  );
}

/**
 * A ship-mode icon (SCM GUN, NAV QT…): the symbol, smaller, centered in a ring. `art` is drawn on
 * the full 24 × 24 grid, so it can reuse other glyphs' paths; `offset` (in those units) centers a
 * symbol whose box isn't centered on that grid.
 */
function modeRing(art: ReactNode, [dx, dy]: [number, number] = [0, 0]): ReactNode {
  return (
    <>
      <circle cx="12" cy="12" r="10.4" {...LINE} strokeWidth="1.5" />
      <g transform={`translate(12 12) scale(0.56) translate(${dx - 12} ${dy - 12})`}>{art}</g>
    </>
  );
}

export type GlyphGroup = "player" | "ship" | "power" | "mode" | "signature";

interface GlyphDef {
  label: string;
  group: GlyphGroup;
  art: ReactNode;
  /** Moves the drawing so its box is centered on the grid (measured: strokes included). */
  offset?: [number, number];
  /** Glyphs with a gauge in them (a thermometer): the drawing for a level, 0–1, instead of `art`. */
  levelArt?: (level: number) => ReactNode;
}

const lerp = (from: number, to: number, t: number) => from + (to - from) * Math.min(1, Math.max(0, t));

/** A gauge column moving with the level. */
const COLUMN_STYLE = { transition: "y 150ms linear, height 150ms linear" } as const;

const GLYPH_ART: Record<GlyphName, GlyphDef> = {
  heart: { label: "Heart (health)", group: "player", offset: [0, -0.5], art: <path d="M12 20.5s-7.6-4.6-9.2-9.4C1.6 7.6 3.8 4.5 7 4.5c2 0 3.6 1.2 5 3.1 1.4-1.9 3-3.1 5-3.1 3.2 0 5.4 3.1 4.2 6.6-1.6 4.8-9.2 9.4-9.2 9.4z" /> },
  oxygen: {
    label: "Oxygen",
    group: "player",
    offset: [0.35, -0.65],
    art: (
      <>
        <circle cx="8.6" cy="10.4" r="5.4" fill="none" stroke="currentColor" strokeWidth="2.3" />
        {/* The subscript 2: a hook over the top, a diagonal down to the left, a flat base. */}
        <path d="M15.9 15.2a2.25 2.25 0 1 1 4.1 1.3L16 20.6h4.4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
  lungs: {
    label: "Lungs (breathable air)",
    group: "player",
    offset: [0, 1],
    art: (
      <>
        <path d={LUNG} />
        <path d={LUNG} transform="matrix(-1 0 0 1 24 0)" />
        <path d="M12 2.6v6.6M15.2 12.4 12 9.2l-3.2 3.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
  hunger: {
    label: "Fork and knife (hunger)",
    group: "player",
    art: <path d="M6 3v6.2c0 1.1.8 2 2 2.3V21h2V11.5c1.2-.3 2-1.2 2-2.3V3h-1.5v5.5h-1V3h-1.5v5.5h-1V3zM16.5 3C15 3 14 5.5 14 9v4h2.2v8h2V3z" />,
  },
  thirst: { label: "Drop (thirst)", group: "player", art: <path d="M12 2.8s-6.4 7.4-6.4 11.6a6.4 6.4 0 0 0 12.8 0C18.4 10.2 12 2.8 12 2.8z" /> },
  body: { label: "Figure", group: "player", art: <path d={FIGURE} /> },
  "body-temp": {
    label: "Figure and thermometer (body temperature)",
    group: "player",
    offset: [-0.45, 0],
    art: (
      <>
        <path d={FIGURE} transform="translate(-4 0)" />
        <path d="M18.2 3.2a1.8 1.8 0 0 1 1.8 1.8v9.2a3.2 3.2 0 1 1-3.6 0V5a1.8 1.8 0 0 1 1.8-1.8z" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <circle cx="18.2" cy="16.85" r="1.6" />
      </>
    ),
    // The column rises from the bulb (empty) to the top of the tube (full).
    levelArt: (level) => {
      const top = lerp(15.4, 4.6, level);
      return (
        <>
          <path d={FIGURE} transform="translate(-4 0)" />
          <path d="M18.2 3.2a1.8 1.8 0 0 1 1.8 1.8v9.2a3.2 3.2 0 1 1-3.6 0V5a1.8 1.8 0 0 1 1.8-1.8z" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <circle cx="18.2" cy="16.85" r="1.6" />
          <rect x="17.5" y={top} width="1.4" height={16.85 - top} rx="0.7" style={COLUMN_STYLE} />
        </>
      );
    },
  },
  thermometer: {
    label: "Thermometer (temperature)",
    group: "player",
    offset: [-1, -0.3],
    art: (
      <>
        <path d="M12 2.5a2.6 2.6 0 0 1 2.6 2.6v8.6a4.6 4.6 0 1 1-5.2 0V5.1A2.6 2.6 0 0 1 12 2.5z" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M11 8h2v7.32a2.4 2.4 0 1 1-2 0z" />
        <path d="M16.5 6h3M16.5 9h2M16.5 12h3" stroke="currentColor" strokeWidth="1.4" />
      </>
    ),
    // The column rises from the bulb (empty) to the top of the tube (full).
    levelArt: (level) => {
      const top = lerp(15.2, 4.6, level);
      return (
        <>
          <path d="M12 2.5a2.6 2.6 0 0 1 2.6 2.6v8.6a4.6 4.6 0 1 1-5.2 0V5.1A2.6 2.6 0 0 1 12 2.5z" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <circle cx="12" cy="17.5" r="2.4" />
          <rect x="11" y={top} width="2" height={17.5 - top} rx="1" style={COLUMN_STYLE} />
          <path d="M16.5 6h3M16.5 9h2M16.5 12h3" stroke="currentColor" strokeWidth="1.4" />
        </>
      );
    },
  },
  radiation: {
    label: "Radiation",
    group: "player",
    offset: [0, 0.67],
    art: (
      <>
        <path d={trefoil()} />
        <circle cx="12" cy="12" r="2" />
      </>
    ),
  },
  pulse: { label: "Pulse (heart rate)", group: "player", offset: [0, -0.5], art: <path d="M2 12.5h4.4l2-5 3.4 10 2.6-7.4 1.6 2.4H22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" /> },
  pill: {
    label: "Pill (intoxication, drugs)",
    group: "player",
    art: (
      // A capsule on the diagonal: one half filled, the other outlined.
      <g transform="rotate(-45 12 12)">
        <rect x="2.9" y="8" width="18.2" height="8" rx="4" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M12 8H6.9a4 4 0 0 0 0 8H12z" />
      </g>
    ),
  },
  pressure: {
    label: "Dial (pressure)",
    group: "player",
    offset: [0, 0.63],
    art: (
      <>
        <path d="M4.2 17.5a8.6 8.6 0 1 1 15.6 0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        {/* The needle stops short of the dial. */}
        <path d="M12 15.2 15.36 10.23" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <circle cx="12" cy="15.2" r="2" />
      </>
    ),
  },
  gravity: {
    label: "Arrow down (gravity)",
    group: "player",
    offset: [0, 0.9],
    art: (
      <>
        <path d="M12 2.5v11M7 9l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M3 18.2h18v2.6H3z" />
      </>
    ),
  },
  ship: { label: "Ship (Arrow, top view)", group: "ship", art: <path d={SHIP} /> },
  shield: { label: "Shield", group: "ship", art: halfShield("M12 2.2 20 5v6.2c0 5-3.4 8.8-8 10.6-4.6-1.8-8-5.6-8-10.6V5z", "M12 2.2v19.6c-4.6-1.8-8-5.6-8-10.6V5z", 1.6) },
  badge: {
    label: "Badge (crime stat)",
    group: "player",
    art: (
      // A shield-shaped badge with a hollow middle for a number (the vital tile's value inside), and two leaves under it.
      <>
        <path d="M12 1.6 20 4.6v6.6c0 5.1-3.4 8.9-8 10.9-4.6-2-8-5.8-8-10.9V4.6z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <circle cx="12" cy="11.2" r="5.4" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <path d="M8.4 17.6c1.3.2 2.5.9 3.6 2 1.1-1.1 2.3-1.8 3.6-2" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      </>
    ),
  },
  quantum: {
    label: "Quantum",
    group: "ship",
    offset: [0.5, 0],
    art: <path d="M4 5.5 11 12l-7 6.5V15l3.4-3L4 9zm8 0 7 6.5-7 6.5V15l3.4-3L12 9z" />,
  },

  // ---------- Power: the systems on the power screen, and the plate of one without power ----------
  "power-weapons": { label: "Weapons", group: "power", art: <path d={BULLETS} /> },
  "power-thrusters": { label: "Thrusters", group: "power", art: <path d="M5.54 7.4 8.2 12l-2.66 4.6M8.55 3.6 13.4 12l-4.85 8.4M15.94 7.4 18.6 12l-2.66 4.6" {...LINE} strokeWidth="2.4" strokeLinecap="square" strokeLinejoin="miter" /> },
  "power-shields": {
    label: "Shields",
    group: "power",
    art: (
      <>
        <circle cx="12" cy="12" r="9.6" {...LINE} strokeWidth="1.8" />
        {halfShield("M12 5.8 16.8 7.6v3.8c0 3-2 5.3-4.8 6.6-2.8-1.3-4.8-3.6-4.8-6.6V7.6z", "M12 5.8V18c-2.8-1.3-4.8-3.6-4.8-6.6V7.6z", 1.4)}
      </>
    ),
  },
  "power-quantum": {
    label: "Quantum drive (atom)",
    group: "power",
    art: (
      <>
        {[0, 60, 120].map((deg) => (
          <ellipse key={deg} cx="12" cy="12" rx="9.8" ry="3.7" transform={`rotate(${deg} 12 12)`} {...LINE} strokeWidth="1.4" />
        ))}
        <circle cx="12" cy="12" r="2" />
      </>
    ),
  },
  "power-radar": {
    label: "Radar",
    group: "power",
    art: (
      <>
        <circle cx="5" cy="19" r="2.1" />
        <path d="M5 12.6a6.4 6.4 0 0 1 6.4 6.4M5 8.4A10.6 10.6 0 0 1 15.6 19M5 4.2A14.8 14.8 0 0 1 19.8 19" {...LINE} strokeWidth="2.1" />
      </>
    ),
  },
  "power-life-support": {
    label: "Life support (heart and pulse)",
    group: "power",
    offset: [0, -0.53],
    art: (
      <>
        <path d="M12 20.5s-7.6-4.6-9.2-9.4C1.6 7.6 3.8 4.5 7 4.5c2 0 3.6 1.2 5 3.1 1.4-1.9 3-3.1 5-3.1 3.2 0 5.4 3.1 4.2 6.6-1.6 4.8-9.2 9.4-9.2 9.4z" {...LINE} strokeWidth="1.7" />
        <path d="M5.2 12.2h3l1.5-2.8 2.4 5.2 1.8-3.8 1 1.4h3.9" {...LINE} strokeWidth="1.6" />
      </>
    ),
  },
  "power-coolers": {
    label: "Coolers (fan)",
    group: "power",
    art: (
      <>
        <circle cx="12" cy="12" r="10.2" {...LINE} strokeWidth="1.5" />
        <path d={fanBlades(5)} />
        <circle cx="12" cy="12" r="1.7" />
      </>
    ),
  },
  "power-tractor": {
    label: "Tractor beam",
    group: "power",
    art: (
      // A ring pierced on the diagonal by a curved beam, an arrowhead on each end outside it.
      <>
        <circle cx="12" cy="12" r="5.8" {...LINE} strokeWidth="1.9" />
        <path d="M5 19.2C8.6 19.2 9.6 15 12 12s3.4-7.2 7-7.2" {...LINE} strokeWidth="2.2" strokeLinecap="butt" />
        <path d="M23 4.8 18.4 1.6V8zM1 19.2l4.6 3.2V16z" />
      </>
    ),
  },
  "power-mining": {
    label: "Mining laser (burst)",
    group: "power",
    art: (
      <>
        <circle cx="12" cy="12" r="2.6" />
        <path d={burst()} {...LINE} strokeWidth="1.9" />
      </>
    ),
  },
  "power-salvage": {
    label: "Salvage (scraper beam)",
    group: "power",
    offset: [0, 0.7],
    art: (
      <>
        <path d="M6.6 2.8h10.8l-2.2 5H8.8z" />
        <path d="M10 9.4 7.4 15.6M14 9.4l2.6 6.2M12 9.4v6.2" {...LINE} strokeWidth="1.5" strokeDasharray="1.6 1.4" strokeLinecap="butt" />
        <path d="M2.8 17.2h18.4v2.6H2.8z" />
      </>
    ),
  },
  "power-offline": {
    label: "Offline (no power)",
    group: "power",
    offset: [0, 0.5],
    art: (
      <>
        <path d="M12 2.8 22 20.2H2z" {...LINE} strokeWidth="1.8" />
        <path d="M13.2 7.6 9 13.8h2.8l-1 4.8 4.2-6.4h-2.8z" />
      </>
    ),
  },

  // ---------- Ship modes: the master modes' icons (SCM GUN, NAV QT…) ----------
  "mode-gun": { label: "Gun mode", group: "mode", art: modeRing(<path d={BULLETS} />) },
  "mode-missile": {
    label: "Missile mode",
    group: "mode",
    art: modeRing(<path d="M12 1.6c1.9 1.7 2.8 4 2.8 6.8v7.4l2.8 2.6V22l-2.8-1.4H9.2L6.4 22v-3.6l2.8-2.6V8.4c0-2.8.9-5.1 2.8-6.8z" {...LINE} strokeWidth="2.6" />),
  },
  "mode-scan": {
    label: "Scanning mode",
    group: "mode",
    art: modeRing(
      // A scope: a circle, an inner arc open toward the top right, and a dot in the middle.
      <>
        <circle cx="12" cy="12" r="9" {...LINE} strokeWidth="2.6" />
        <path d={`M ${at(4.8, 90)} A 4.8 4.8 0 1 1 ${at(4.8, 0)}`} {...LINE} strokeWidth="2.6" />
        <circle cx="12" cy="12" r="1.9" />
      </>,
    ),
  },
  "mode-flight": { label: "Flight mode (Arrow)", group: "mode", art: modeRing(<path d={SHIP} transform="translate(12 12) scale(1.2) translate(-12 -12)" />) },
  "mode-quantum": {
    label: "Quantum mode (ship and jump tunnel)",
    group: "mode",
    art: modeRing(
      // The ship at the lower left, flying up and right into a jump tunnel seen in perspective: rings
      // that shrink and drift toward the upper right, nested like the tunnel's receding mouth.
      <>
        <g transform="translate(3.88 20.12) rotate(45) scale(0.46) translate(-12 -12)">
          <path d={SHIP} />
        </g>
        <circle cx="13.6" cy="10.4" r="7.4" {...LINE} strokeWidth="2.2" />
        <circle cx="16" cy="8" r="4.4" {...LINE} strokeWidth="2" />
        <circle cx="17.6" cy="6.4" r="1.9" {...LINE} strokeWidth="1.8" />
      </>,
      [1.57, -1.57],
    ),
  },

  // ---------- Signatures: what the ship gives off ----------
  "sig-ir": { label: "IR signature (heat)", group: "signature", art: <path d={[6, 12, 18].map((x) => `M${x} 3.5c-3.4 2.6 3.4 5.9 0 8.5s3.4 5.9 0 8.5`).join("")} {...LINE} strokeWidth="2.4" /> },
  "sig-em": { label: "EM signature (lightning)", group: "signature", art: <path d="M14.4 1.8 5.4 13.6h5.8l-1.6 8.6 9-12h-5.8z" /> },
  "sig-cs": {
    label: "Cross-section signature",
    group: "signature",
    art: (
      <>
        <path d="M12 6.6 17.4 12 12 17.4 6.6 12z" />
        <path d="M5.4 8.2 1.8 12l3.6 3.8M18.6 8.2l3.6 3.8-3.6 3.8" {...LINE} strokeWidth="2" />
      </>
    ),
  },
};

export const GLYPH_NAMES = Object.keys(GLYPH_ART) as GlyphName[];

/** The groups the icon picker shows the glyphs in, in order. */
export const GLYPH_GROUPS: Array<{ group: GlyphGroup; title: string; names: GlyphName[] }> = (
  [
    ["player", "Player"],
    ["ship", "Ship"],
    ["power", "Power"],
    ["mode", "Ship modes"],
    ["signature", "Signatures"],
  ] as const
).map(([group, title]) => ({ group, title, names: GLYPH_NAMES.filter((name) => GLYPH_ART[name].group === group) }));

/** The glyph's name for people, e.g. "Weapons". */
export function glyphLabel(name: GlyphName): string {
  return GLYPH_ART[name].label;
}

/** The glyph's centering offset, if it has one. */
export function glyphOffset(name: GlyphName): [number, number] | undefined {
  return GLYPH_ART[name].offset;
}

/** The glyph's group. */
export function glyphGroup(name: GlyphName): GlyphGroup {
  return GLYPH_ART[name].group;
}

export function isGlyph(name: unknown): name is GlyphName {
  return typeof name === "string" && Object.hasOwn(GLYPH_ART, name);
}

const Svg = styled.svg`
  display: block;
  width: 100%;
  height: 100%;
  fill: currentColor;
  pointer-events: none;
`;

/** Whether the glyph has a gauge that can show a level (Glyph's `level`). */
export function hasLevel(name: unknown): boolean {
  return isGlyph(name) && GLYPH_ART[name].levelArt !== undefined;
}

/** A glyph that fills its box, keeping square; nothing for an unknown name. */
export function Glyph({ name, level }: { name: GlyphName | undefined; level?: number }) {
  if (!isGlyph(name)) return null;
  const { offset, levelArt } = GLYPH_ART[name];
  const art = level !== undefined && levelArt ? levelArt(level) : GLYPH_ART[name].art;
  return (
    <Svg viewBox="0 0 24 24" aria-hidden>
      {offset ? <g transform={`translate(${offset[0]} ${offset[1]})`}>{art}</g> : art}
    </Svg>
  );
}
