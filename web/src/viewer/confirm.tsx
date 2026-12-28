import { keyframes } from "@emotion/react";
import styled from "@emotion/styled";
import type { Widget } from "../layout/types";
import { fitText } from "../widgets/parts";

// What a button that asks to be confirmed shows over itself (layout/types.ts, ActionConfirm). The PC
// decides when it's confirmed (GameActionService.cs); this only shows how far it is.

const fill = keyframes`
  from { transform: scaleX(0); }
  to { transform: scaleX(1); }
`;
const blink = keyframes`
  50% { opacity: 0.45; }
`;

const Cover = styled.div`
  position: absolute;
  top: 0;
  bottom: 0;
  overflow: hidden;
  border-radius: 6px;
  /* The button under it takes the press. */
  pointer-events: none;
`;

const Fill = styled.div`
  position: absolute;
  inset: 0;
  background: color-mix(in srgb, var(--theme-rejected) 55%, transparent);
  transform-origin: left;
  animation: ${fill} linear both;
`;

const Again = styled.div`
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  padding: 2px;
  border: 2px solid var(--theme-rejected);
  border-radius: 6px;
  background: color-mix(in srgb, var(--theme-rejected) 35%, var(--theme-background));
  color: var(--theme-text);
  font-size: ${fitText(14)};
  font-weight: 700;
  line-height: 1.1;
  text-align: center;
  animation: ${blink} 0.8s steps(1) infinite;
`;

/** Where a part of the widget is: the switches of a rocker share its width. */
function partArea(widget: Widget, part: number) {
  const count = "switches" in widget ? Math.max(1, widget.switches.length) : 1;
  return { left: `${(100 * part) / count}%`, width: `${100 / count}%` };
}

interface Props {
  widget: Widget;
  part: number;
}

/** Fills up while the button is held, for as long as it has to be. */
export function ConfirmHold({ widget, part, ms }: Props & { ms: number }) {
  return (
    <Cover style={partArea(widget, part)} data-confirm="hold" aria-hidden>
      <Fill style={{ animationDuration: `${ms}ms` }} />
    </Cover>
  );
}

/** The button was tapped once: a second tap sends it. */
export function ConfirmTap({ widget, part }: Props) {
  return (
    <Cover style={partArea(widget, part)} data-confirm="tap" role="status">
      <Again>TAP AGAIN</Again>
    </Cover>
  );
}
