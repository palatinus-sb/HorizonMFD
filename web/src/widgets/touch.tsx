import styled from "@emotion/styled";
import { iconImages } from "../layout/icons";
import { renderTemplate } from "../layout/template";
import type { TouchButton } from "../layout/types";
import { Body, Icon, Main, Sub } from "./parts";
import { touchVariants } from "./gameActionPresets";
import { ACTIVE, base, CONTROL_STATES, controlState, defineKind, pendingOn, PROCESSING, STANDBY, type RendererProps, type Resolved } from "./kind";

// The touchscreen button: a rounded, unfilled box with a tinted frame. Held, active and
// processing light the frame and a second line just inside it, in the state's color.

export const TOUCH_BORDER = 3;
export const TOUCH_RADIUS = 8;
/** px between the outer frame and the inner line. */
const INNER_INSET = 3;
const INNER_RADIUS = Math.max(2, TOUCH_RADIUS - TOUCH_BORDER - INNER_INSET);

interface TouchResolved extends Resolved {
  label: string;
  sublabel?: string;
  icon?: TouchButton["icon"];
}

const Frame = styled.span`
  position: absolute;
  inset: 0;
  border: ${TOUCH_BORDER}px solid color-mix(in srgb, var(--widget-color) 55%, var(--theme-background));
  border-radius: ${TOUCH_RADIUS}px;
  pointer-events: none;
  transition: border-color 80ms;

  &[data-on="true"] {
    border-color: var(--widget-color);
  }
  &[data-on="true"]::after {
    content: "";
    position: absolute;
    inset: ${INNER_INSET}px;
    border: ${TOUCH_BORDER}px solid var(--widget-color);
    border-radius: ${INNER_RADIUS}px;
  }
  /* A press that didn't reach the game (the cell's data-rejected). */
  [data-rejected="true"] > & {
    border-color: var(--press-rejected, var(--theme-rejected));
  }
`;

function TouchView({ resolved }: RendererProps<TouchButton, TouchResolved>) {
  return (
    <>
      <Frame data-on={resolved.state !== "idle"} aria-hidden />
      <Body alignTo="center">
        <Icon icon={resolved.icon} />
        {resolved.label && <Main>{resolved.label}</Main>}
        {resolved.sublabel && <Sub>{resolved.sublabel}</Sub>}
      </Body>
    </>
  );
}

/** A touchscreen button that presses keys; it can also show an in-game state (active, processing). */
export const touchButtonKind = defineKind<TouchButton, TouchResolved>({
  kind: "touch-button",
  label: "Touch button",
  hint: "Presses keys or triggers a game action",
  group: "controls",
  text: "sans",
  size: { w: 1, h: 1 },
  required: { label: "" },
  create: () => ({ label: "BUTTON" }),
  variants: touchVariants(() => ({ label: "BUTTON" })),
  name: (w) => w.label,
  resolve: (w, ctx, o) => {
    const state = controlState(w.processing?.when, w.active?.when, ctx, o);
    const look = state === "active" ? w.active : state === "processing" ? w.processing : undefined;
    // Held looks like on, unless it has a color of its own.
    const own = state === "pressed" ? (w.pressedColor ?? w.active?.color) : look?.color;
    const color = own ?? (state === "processing" ? PROCESSING : (w.color ?? (state === "idle" ? STANDBY : ACTIVE)));
    const label = look?.label ?? w.label;
    const sublabel = look?.sublabel ?? w.sublabel;
    return {
      ...base(state, o, { color, animation: look?.animation ?? "none" }),
      label: renderTemplate(label, ctx),
      sublabel: sublabel === undefined ? undefined : renderTemplate(sublabel, ctx),
      icon: w.icon,
    };
  },
  Renderer: TouchView,
  states: CONTROL_STATES,
  control: true,
  onState: (w) => w.active?.when,
  pending: pendingOn<TouchButton>((w) => [w.processing?.when, w.active?.when], (w) => w.pendingTimeoutMs),
  images: iconImages,
});
