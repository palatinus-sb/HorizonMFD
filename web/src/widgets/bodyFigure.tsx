import styled from "@emotion/styled";
import type { BodyPart, Severity } from "../layout/injuries";
import { themeRef } from "../layout/theme";

// The player's body as an outline, after the figure on the game's HUD: seen from behind, so its left
// arm is on the left. The widgets color its parts (what is worn, what is injured) and can put a short
// text beside each, on a line that leads to it.

export type FigurePart = BodyPart | "backpack";

/** An injured part, as the game's HUD colors them. */
export const SEVERITY_COLORS: Record<Severity, string> = { minor: themeRef("text"), moderate: themeRef("processing"), severe: themeRef("rejected") };

/** The outlines' color (`--figure-line`) for a figure in the color `--figure`. */
export const FIGURE_LINE = "color-mix(in srgb, var(--figure) 75%, var(--theme-text))";

export interface PartLook {
  /** Default: none, only the outline. */
  fill?: string;
  /** Default: --figure-line. */
  line?: string;
  /** A thick outline, to mark the part. */
  bold?: boolean;
  dashed?: boolean;
  /** An X over it. Only the head and torso have room for one. */
  crossed?: boolean;
  /** Beside the part: a letter or a number. */
  label?: string;
  /** Puts the label on the other side of the body than usual. */
  labelAcross?: boolean;
}

const HEAD = "M50 5C55.5 5 58.8 10 58.6 17 58.4 25 54.5 32.5 50 32.5 45.5 32.5 41.6 25 41.4 17 41.2 10 44.5 5 50 5z";
const TORSO =
  "M50 38.5C56 38.5 61 40 64 43.5 66.5 46.5 66 52 65.5 60 65.2 68 64.2 74 64.3 82 64.5 88 65.5 91 65 94.5 64.8 96 64 96.6 63 97.3L52 105.6C50.7 106.5 49.3 106.5 48 105.6L37 97.3C36 96.6 35.2 96 35 94.5 34.5 91 35.5 88 35.7 82 35.8 74 34.8 68 34.5 60 34 52 33.5 46.5 36 43.5 39 40 44 38.5 50 38.5z";
// The right ones; the left ones are these mirrored.
const ARM = "M70 47C71 43.5 74.5 43.5 75.5 47 77 55 79 62 80.5 70 82 80 85.5 90 87 101 87.5 106 88.5 112 87.5 118 87 122 82.5 122.5 81.5 119 80 113 79.5 108 79 103 77 94 74 88 73.5 80 72.5 70 69.5 58 70 47z";
const LEG =
  "M66 102C67.5 112 69 122 68.5 134 68 144 66.5 150 67.5 160 68.5 172 66 186 64.5 200 64.3 204 66 206 70 207 74.5 208 75.5 210 75 212.5 74.8 214 74 214.5 72 214.5H60.5C58.5 214.5 57.8 213 58 211 58.6 206 59.8 202 59.5 197 59.2 188 57.5 182 57 172 56.8 164 56.8 156 55.5 147 54 137 52.5 126 53 115 53.1 113 54 112 55 111L64 102.5C65 101.6 65.8 101.4 66 102z";
const BACKPACK = "M102 50.5a3.5 3.5 0 0 1 3.5-3.5h15a3.5 3.5 0 0 1 3.5 3.5V88a3 3 0 0 1-3 3h-16a3 3 0 0 1-3-3z";
const MIRROR = "matrix(-1 0 0 1 100 0)";

/** The right half of a body in one piece, from the neck round the arm and leg to the crotch: a point, then curves of three each. It follows TORSO, ARM and LEG. */
const SUIT_HALF = [
  [50, 38.5],
  [[56, 38.5], [60, 40], [65, 42]],
  [[69, 43], [74, 43], [75.5, 47]],
  [[77, 55], [79, 62], [80.5, 70]],
  [[82, 80], [85.5, 90], [87, 101]],
  [[87.5, 106], [88.5, 112], [87.5, 118]],
  [[87, 122], [82.5, 122.5], [81.5, 119]],
  [[80, 113], [79.5, 108], [79, 103]],
  [[77, 94], [74, 88], [73.5, 80]],
  [[73, 72], [71, 65], [68.5, 58]],
  [[66, 65], [64.4, 74], [64.3, 82]],
  [[64.4, 90], [65.2, 96], [66, 102]],
  [[67.5, 112], [69, 122], [68.5, 134]],
  [[68, 144], [66.5, 150], [67.5, 160]],
  [[68.5, 172], [66, 186], [64.5, 200]],
  [[64.3, 204], [66, 206], [70, 207]],
  [[74.5, 208], [75.5, 210], [75, 212.5]],
  [[74.8, 214], [74, 214.5], [72, 214.5]],
  [[68, 214.5], [64, 214.5], [60.5, 214.5]],
  [[58.5, 214.5], [57.8, 213], [58, 211]],
  [[58.6, 206], [59.8, 202], [59.5, 197]],
  [[59.2, 188], [57.5, 182], [57, 172]],
  [[56.8, 164], [56.8, 156], [55.5, 147]],
  [[54, 137], [52.5, 126], [53, 115]],
  [[53, 112], [52, 110.5], [50, 110.5]],
].flat(2);

/** One closed path of a right half, which starts and ends in the middle, and its mirror image. */
function wholePath(half: readonly number[]): string {
  const points = Array.from({ length: half.length / 2 }, (_, i) => [half[2 * i], half[2 * i + 1]]);
  const left = points.map(([x, y]) => [100 - x, y]).reverse();
  const [start, ...rest] = [...points, ...left.slice(1)];
  return `M${start.join(" ")}C${rest.map((p) => p.join(" ")).join(" ")}z`;
}

const SUIT = wholePath(SUIT_HALF);
/** What a suit doesn't cover. */
const BARE: readonly FigurePart[] = ["head", "backpack"];

interface PartShape {
  path: string;
  mirrored?: boolean;
  /** The line that leads to its text. */
  leader: string;
  text: { x: number; y: number; anchor: "start" | "middle" | "end" };
  cross?: string;
}

const PARTS: Record<FigurePart, PartShape> = {
  head: { path: HEAD, leader: "M61 16L69 12", text: { x: 73, y: 18, anchor: "start" }, cross: "M47 14.8L53 23.2M53 14.8L47 23.2" },
  torso: { path: TORSO, leader: "M37 41L29 32", text: { x: 25.5, y: 33, anchor: "end" }, cross: "M44 60.6L56 77.4M56 60.6L44 77.4" },
  leftArm: { path: ARM, mirrored: true, leader: "M17 82L10 79", text: { x: 6, y: 85, anchor: "end" } },
  rightArm: { path: ARM, leader: "M83 82L90 79", text: { x: 94, y: 85, anchor: "start" } },
  leftLeg: { path: LEG, mirrored: true, leader: "M30 156L22 160", text: { x: 18, y: 167, anchor: "end" } },
  rightLeg: { path: LEG, leader: "M70 156L78 160", text: { x: 82, y: 167, anchor: "start" } },
  backpack: { path: BACKPACK, leader: "M113 95V100", text: { x: 113, y: 117, anchor: "middle" } },
};

const HEIGHT = 218;

/** Which end of a text is at its place, mirrored. */
const ACROSS = { start: "end", middle: "middle", end: "start" } as const;

const Svg = styled.svg`
  display: block;
  min-width: 0;
  min-height: 0;
  stroke-linejoin: round;
  stroke-linecap: round;

  & text {
    fill: var(--theme-text);
    font-size: 18px;
    font-weight: 700;
  }
  & [data-side] {
    fill: var(--theme-muted);
    font-size: 13px;
    font-weight: 400;
  }
`;

interface Props {
  parts: Partial<Record<FigurePart, PartLook>>;
  /** What it shows, in words. */
  description: string;
  /** The color of a suit: draws all but the head in one piece, under the parts that have a look of their own. */
  suit?: string;
  /** Draws the backpack beside the body. */
  backpack?: boolean;
  /** Keeps room beside it for the parts' texts, and shows them. */
  labels?: boolean;
  /** Marks the figure's left and right. */
  sides?: boolean;
  className?: string;
}

/** The figure, as large as its box allows. Its outlines are in `--figure-line`. */
export function BodyFigure({ parts, description, suit, backpack = false, labels = false, sides = false, className }: Props) {
  const left = labels ? -11 : 9;
  const right = backpack ? 126 : labels ? 111 : 91;
  const shown = (Object.keys(PARTS) as FigurePart[]).filter((part) => (backpack || part !== "backpack") && (suit === undefined || BARE.includes(part) || parts[part] !== undefined));
  return (
    <Svg className={className} role="img" aria-label={description} viewBox={`${left} 0 ${right - left} ${HEIGHT}`} style={{ aspectRatio: `${right - left} / ${HEIGHT}` }}>
      {suit !== undefined && <path data-suit d={SUIT} strokeWidth={1.8} style={{ fill: suit, stroke: "var(--figure-line)" }} />}
      {shown.map((part) => {
        const { path, mirrored, cross } = PARTS[part];
        const look = parts[part] ?? {};
        const line = look.line ?? "var(--figure-line)";
        return (
          <g key={part} data-part-of-body={part} data-filled={look.fill !== undefined || undefined}>
            <path d={path} transform={mirrored ? MIRROR : undefined} strokeWidth={look.bold ? 4 : 1.8} strokeDasharray={look.dashed ? "4 3" : undefined} style={{ fill: look.fill ?? "none", stroke: line }} />
            {part === "backpack" && (
              <>
                <path d="M102 60h22M107 70h12v13h-12z" strokeWidth={1.6} style={{ fill: "none", stroke: look.fill ? "var(--theme-background)" : line }} />
                <path d="M110 46.5v-3h6v3" strokeWidth={1.6} style={{ fill: "none", stroke: line }} />
              </>
            )}
            {look.crossed && cross && <path data-cross d={cross} strokeWidth={2} style={{ fill: "none", stroke: "var(--theme-background)" }} />}
          </g>
        );
      })}
      {labels &&
        shown.map((part) => {
          const { label, labelAcross: across } = parts[part] ?? {};
          const { leader, text } = PARTS[part];
          return (
            label && (
              <g key={part} data-label-of={part}>
                <path d={leader} transform={across ? MIRROR : undefined} strokeWidth={2.6} style={{ fill: "none", stroke: "var(--figure-line)" }} />
                <text x={across ? 100 - text.x : text.x} y={text.y} textAnchor={across ? ACROSS[text.anchor] : text.anchor}>
                  {label}
                </text>
              </g>
            )
          );
        })}
      {sides && (
        <g textAnchor="middle" aria-hidden>
          <text data-side="left" x={15} y={138}>
            L
          </text>
          <text data-side="right" x={85} y={138}>
            R
          </text>
        </g>
      )}
    </Svg>
  );
}
