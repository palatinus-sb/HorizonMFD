import styled from "@emotion/styled";
import { useState, type CSSProperties } from "react";
import { headingOf, headingTicks, unwrapHeading } from "../layout/heading";
import { themeRef } from "../layout/theme";
import type { DataBinding, Heading } from "../layout/types";
import { base, defineKind, type RendererProps, type Resolved } from "./kind";
import { fitPx, fitText } from "./parts";
import { useThrottled } from "./useThrottled";

// The ship's heading as a compass strip: the ticks slide under a fixed marker in the middle, with
// the number above them, over them, or left out.

/** The strip glides between values (telemetry arrives ~10 times a second), as the gauge's fill does. */
const GLIDE_MS = 150;
const NUMBER_INTERVAL_MS = 200;

export const DEFAULT_HEADING: DataBinding = { section: "vehicle", path: "state.flight.instruments.heading", format: { decimals: 0 } };
export const DEFAULT_SPAN = 90;
export const DEFAULT_MARKER = themeRef("active");

interface HeadingResolved extends Resolved {
  /** Degrees; undefined without a value. */
  heading?: number;
  text: string;
  span: number;
  markerColor: string;
}

const Box = styled.div`
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  padding: ${fitPx(4)} ${fitPx(6)};
  overflow: hidden;
  transition: opacity 0.2s;

  &[data-missing="true"] {
    opacity: 0.4;
  }
`;

const Readout = styled.span`
  flex: none;
  min-width: 3ch;
  padding: 0 ${fitPx(6)};
  border: 1px solid var(--marker);
  border-radius: 2px;
  background: var(--theme-background);
  color: var(--theme-text);
  font-size: ${fitText(18)};
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
  text-align: center;
  white-space: nowrap;

  /* On the strip's line, as tall as the ticks with their labels, so none shows around it. */
  &[data-inline="true"] {
    position: absolute;
    bottom: 0;
    left: 50%;
    line-height: 1.5;
    transform: translateX(-50%);
  }
`;

const Strip = styled.div`
  position: relative;
  flex: 0 1 ${fitPx(64)};
  align-self: stretch;
  min-height: 0;

  /* Under the number: only the marker's triangle and a short line fit between them. */
  &[data-under="true"] {
    flex-basis: ${fitPx(40)};
  }
`;

/** Fades the ticks out at both ends. */
const Window = styled.div`
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-bottom: 1px solid var(--widget-color);
  mask-image: linear-gradient(90deg, transparent, #000 15% 85%, transparent);
`;

/** As wide as the strip, so its percentages (and its shift's) are parts of the degrees shown. */
const Rail = styled.div`
  position: absolute;
  inset: 0;
  transition: transform ${GLIDE_MS}ms linear;
`;

const Tick = styled.div`
  position: absolute;
  bottom: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${fitPx(2)};
  color: var(--theme-muted);
  font-size: ${fitText(12)};
  font-variant-numeric: tabular-nums;
  line-height: 1;
  transform: translateX(-50%);

  &::after {
    content: "";
    width: 1px;
    height: ${fitPx(6)};
    background: var(--widget-color);
    opacity: 0.7;
  }
  &[data-labelled="true"]::after {
    height: ${fitPx(10)};
    opacity: 1;
  }
  &[data-point="true"] {
    color: var(--theme-text);
    font-size: ${fitText(14)};
    font-weight: 600;
  }
`;

/** A triangle over a line down the middle, which ends above the ticks' labels. */
const Marker = styled.div`
  position: absolute;
  top: 0;
  bottom: ${fitPx(30)};
  left: 50%;
  width: 2px;
  margin-left: -1px;
  background: var(--marker);
  opacity: 0.9;

  &::before {
    content: "";
    position: absolute;
    top: 0;
    left: 50%;
    border: ${fitPx(5)} solid transparent;
    border-top-color: var(--marker);
    border-bottom: none;
    transform: translateX(-50%);
  }
`;

/** The heading as an angle that goes on past north (state adjusted during render, as React allows for values derived from props). */
function useStripAngle(heading: number | undefined): number {
  const [angle, setAngle] = useState(heading ?? 0);
  const next = heading === undefined ? angle : unwrapHeading(angle, heading);
  if (next !== angle) setAngle(next);
  return next;
}

function HeadingView({ widget, resolved }: RendererProps<Heading, HeadingResolved>) {
  const { span, heading } = resolved;
  const text = useThrottled(resolved.text, NUMBER_INTERVAL_MS);
  const angle = useStripAngle(heading);
  const look = widget.look ?? "above";
  return (
    <Box data-missing={heading === undefined || undefined} style={{ "--marker": resolved.markerColor } as CSSProperties}>
      {look === "above" && <Readout>{text}</Readout>}
      <Strip data-under={look === "above" || undefined}>
        <Window aria-hidden>
          <Rail style={{ transform: `translateX(${(-angle / span) * 100}%)` }}>
            {headingTicks(angle, span).map((tick) => (
              <Tick key={tick.angle} data-labelled={tick.label !== undefined || undefined} data-point={tick.point || undefined} style={{ left: `${50 + (tick.angle / span) * 100}%` }}>
                {tick.label}
              </Tick>
            ))}
          </Rail>
        </Window>
        {look === "inline" ? <Readout data-inline>{text}</Readout> : <Marker />}
      </Strip>
    </Box>
  );
}

/** The heading on a compass strip. */
export const headingKind = defineKind<Heading, HeadingResolved>({
  kind: "heading",
  label: "Heading",
  hint: "Compass strip",
  group: "status",
  text: "sans",
  square: false,
  size: { w: 3, h: 1 },
  create: () => ({ value: structuredClone(DEFAULT_HEADING) }),
  name: () => "Heading",
  resolve: (w, ctx, o) => ({
    ...base("idle", o, { color: w.color ?? themeRef("standby") }),
    ...headingOf(w.value ?? DEFAULT_HEADING, ctx),
    // A hand-written span may be anything.
    span: Math.min(360, Math.max(30, w.span ?? DEFAULT_SPAN)) || DEFAULT_SPAN,
    markerColor: w.markerColor ?? DEFAULT_MARKER,
  }),
  Renderer: HeadingView,
});
