import { formatValue } from "./format";
import type { DataBinding } from "./types";
import { readValue, toNumber, type ValueContext } from "./values";

// The compass strip's numbers (vehicle › state.flight.instruments.heading: degrees clockwise from
// north, 0–360).

/** An angle as a heading: 0 up to 360, never 360 itself. */
export function toHeading(degrees: number): number {
  // As it is when it can be: adding and taking off 360 costs precision.
  if (degrees >= 0 && degrees < 360) return degrees;
  return ((degrees % 360) + 360) % 360;
}

/** A turn smaller than this isn't one (and would never settle, as floats don't add up exactly). */
const STILL = 1e-6;

/**
 * The angle nearest to `previous` that points to `heading`: from 359 to 1 it goes on to 361 instead of
 * all the way back, so the strip slides the short way. `previous` itself while the heading stays the same.
 */
export function unwrapHeading(previous: number, heading: number): number {
  const turn = ((((heading - previous) % 360) + 540) % 360) - 180;
  return Math.abs(turn) < STILL ? previous : previous + turn;
}

export interface HeadingTick {
  /** Unwrapped degrees, like the strip's own angle. */
  angle: number;
  label?: string;
  /** Marked with a letter (N, NE…) rather than a number. */
  point: boolean;
}

const POINTS: Record<number, string> = { 0: "N", 45: "NE", 90: "E", 135: "SE", 180: "S", 225: "SW", 270: "W", 315: "NW" };

/** More degrees than this on the strip leave no room for the numbers between the letters. */
const NUMBERS_UP_TO = 90;
/** Degrees drawn past both ends, so the strip has something to slide in. */
const MARGIN = 20;

function tickAt(angle: number, span: number): HeadingTick | undefined {
  const heading = toHeading(angle);
  const point = POINTS[heading];
  if (point) return { angle, label: point, point: true };
  if (heading % 10 !== 0) return undefined;
  return { angle, label: heading % 30 === 0 && span <= NUMBERS_UP_TO ? String(heading) : undefined, point: false };
}

/** The ticks on a strip of `span` degrees around `angle`: every 10°, and the eight points of the compass. */
export function headingTicks(angle: number, span: number): HeadingTick[] {
  const from = Math.ceil((angle - span / 2 - MARGIN) / 5) * 5;
  const to = angle + span / 2 + MARGIN;
  const ticks: HeadingTick[] = [];
  for (let a = from; a <= to; a += 5) {
    const tick = tickAt(a, span);
    if (tick) ticks.push(tick);
  }
  return ticks;
}

/** The heading a binding reads (undefined without one), and its text: rounded up to 360 it is 0. */
export function headingOf(binding: DataBinding, ctx: ValueContext): { heading?: number; text: string } {
  const raw = readValue(ctx, binding).value;
  const degrees = toNumber(raw);
  if (degrees === undefined) return { text: formatValue(raw, binding.format) };
  const heading = toHeading(degrees);
  const decimals = binding.format?.decimals;
  const roundsToFull = decimals !== undefined && Math.round(heading * 10 ** decimals) >= 360 * 10 ** decimals;
  return { heading, text: formatValue(roundsToFull ? 0 : heading, binding.format) };
}
