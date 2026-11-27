import { css, Global } from "@emotion/react";
import { CHAMFER, CONTROL_BORDER, PALETTE } from "./theme";

// Star Citizen's corner: the bottom-right corner cut off at 45°, with the border running along the cut.
// Browsers with `corner-shape` draw it natively. Elsewhere (e.g. Safari) clip-path cuts the corner (and the border
// with it) and a pseudo-element draws the border back along the diagonal: a real border whose color is inherited
// from the element's own, so it follows every state and animates with it. Its width can't follow the browser's
// rounding of border widths to device pixels, so at some zoom levels it is a little off.

/** The cut: everything but a triangle at the bottom right. */
const CLIP = `polygon(0 0, 100% 0, 100% calc(100% - ${CHAMFER}px), calc(100% - ${CHAMFER}px) 100%, 0 100%)`;

/**
 * A line along the cut, as thick as the element's border (`width`): a band twice that thick, centered on the cut
 * and turned 45°, of which the clip leaves the inner half. It runs a little past both ends of the cut (clipped
 * too) so it meets the straight edges without a gap. The box is placed from inside the border while the clip is
 * measured from its outside, hence the `- width`.
 */
function edge(width: number) {
  const length = CHAMFER * Math.SQRT2 + 2 * width;
  const center = CHAMFER / 2 - width;
  return `
    content: "";
    position: absolute;
    right: ${center - length / 2}px;
    bottom: ${center - width}px;
    box-sizing: content-box;
    width: ${length}px;
    height: 0;
    border-style: solid;
    border-width: ${width}px 0;
    border-color: inherit;
    transform: rotate(-45deg);
    pointer-events: none;
  `;
}

/** Buttons you act on (not text or link buttons). Doubled classes outrank antd's own radius. */
const BUTTONS = ".ant-btn.ant-btn-variant-solid, .ant-btn.ant-btn-variant-outlined, .ant-btn.ant-btn-variant-dashed";
const CARDS = ".ant-card.ant-card";

const styles = css`
  ${BUTTONS} {
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  /* Cards that are links (the home page): bordered like the outlined buttons, and lit like them on hover. */
  .ant-card.nav-card {
    border: ${CONTROL_BORDER}px solid ${PALETTE.controlBorder};
    transition: border-color 0.2s;

    &:hover,
    a:focus-visible > & {
      border-color: var(--ant-color-primary);
    }
  }

  /*
   * Where the browser can bevel a corner itself (Chromium 139+), it draws the cut and its border: the same width
   * as the other edges at every zoom, in every state, and fading with them.
   */
  @supports (corner-shape: bevel) {
    ${BUTTONS}, ${CARDS} {
      border-bottom-right-radius: ${CHAMFER}px;
      corner-shape: round round bevel round;
    }
  }

  /* Elsewhere: clip the corner off and draw the border back along the cut. */
  @supports not (corner-shape: bevel) {
    ${BUTTONS} {
      clip-path: ${CLIP};

      /* The focus ring sits inside, where the cut doesn't hide it. */
      &:focus-visible {
        outline-offset: -3px;
      }
      /* Every variant: a solid button's border is transparent (so is the line), until it is disabled. */
      &::after {
        ${edge(CONTROL_BORDER)}
      }
    }
    ${CARDS} {
      position: relative;
      clip-path: ${CLIP};

      &::after {
        ${edge(1)}
      }
    }
    .ant-card.nav-card::after {
      ${edge(CONTROL_BORDER)}
    }
  }

  /* Headings and tab labels in the same voice as the buttons. */
  .ant-card-head-title,
  .ant-menu-horizontal > .ant-menu-item {
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
`;

/** The chamfer rules, once for the whole app. */
export function ChamferStyles() {
  return <Global styles={styles} />;
}
