import styled from "@emotion/styled";
import { TOUCH_BORDER, TOUCH_RADIUS } from "../gridParts";
import { Body, Icon, Main, Sub } from "./parts";
import type { WidgetRendererProps } from "./registry";

// The touchscreen look for buttons and toggles (ButtonOptions.look "touch"): a rounded, unfilled box with a
// tinted border (the cell draws it, gridParts.tsx). Pressed, active and processing draw the border
// and a second line just inside it in the state's color (StateLook.color, `--button-color`).

/** px between the outer border and the inner line. */
const INNER_INSET = 3;
/** The inner line's corners follow the outer ones (same center), at least slightly rounded. */
const INNER_RADIUS = Math.max(2, TOUCH_RADIUS - TOUCH_BORDER - INNER_INSET);

const Inner = styled.span`
  position: absolute;
  inset: ${INNER_INSET}px;
  border: ${TOUCH_BORDER}px solid var(--button-color);
  border-radius: ${INNER_RADIUS}px;
  pointer-events: none;
`;

export function TouchButton({ widget, resolved }: WidgetRendererProps) {
  const { state } = resolved;
  return (
    <>
      {state !== "idle" && <Inner aria-hidden />}
      <Body alignTo={widget.align ?? "center"}>
        <Icon icon={resolved.icon} />
        <Main>{resolved.text ?? (resolved.icon ? undefined : widget.id)}</Main>
        {resolved.subtitle && <Sub>{resolved.subtitle}</Sub>}
      </Body>
    </>
  );
}
