import { css, Global } from "@emotion/react";
import { CHAMFER, CONTROL_BORDER, PALETTE } from "./theme";

// Star Citizen's corner: the bottom-right corner cut off at 45°, with the border running along the cut.
// clip-path cuts the corner (and the border with it); a pseudo-element draws the border back along the diagonal,
// in the element's own border color, so it follows hover, danger and the layout themes.

/** The cut: everything but a triangle at the bottom right. */
const CLIP = `polygon(0 0, 100% 0, 100% calc(100% - ${CHAMFER}px), calc(100% - ${CHAMFER}px) 100%, 0 100%)`;

/**
 * A `width` px line along the cut, in `color`: just inside it, as the clip hides everything beyond. `width` is also
 * the element's border width: an absolute box is placed from inside the border, while the clip is measured from
 * its outside, so the box moves out by the border to sit on the cut and meet the straight edges.
 */
function edge(color: string, width: number) {
  return `
    content: "";
    position: absolute;
    right: -${width}px;
    bottom: -${width}px;
    width: ${CHAMFER}px;
    height: ${CHAMFER}px;
    pointer-events: none;
    background: linear-gradient(to top left, transparent 50%, ${color} 50%, ${color} calc(50% + ${width}px), transparent calc(50% + ${width}px));
  `;
}

const styles = css`
  /* Buttons you act on (not text or link buttons): cut corner, bold uppercase label. */
  .ant-btn-variant-solid,
  .ant-btn-variant-outlined,
  .ant-btn-variant-dashed {
    clip-path: ${CLIP};
    text-transform: uppercase;
    letter-spacing: 0.04em;

    /* The focus ring sits inside, where the cut doesn't hide it. */
    &:focus-visible {
      outline-offset: -3px;
    }
  }
  .ant-btn-variant-outlined,
  .ant-btn-variant-dashed {
    &::after {
      ${edge("var(--ant-btn-border-color)", CONTROL_BORDER)}
    }
    &:not(:disabled):hover::after {
      ${edge("var(--ant-btn-border-color-hover)", CONTROL_BORDER)}
    }
  }

  /* Cards and the inputs keep the small radius; cards get the cut too. */
  .ant-card {
    position: relative;
    clip-path: ${CLIP};

    &::after {
      ${edge("var(--ant-color-border-secondary)", 1)}
    }
  }

  /* Cards that are links (the home page): bordered like the outlined buttons, and lit like them on hover. */
  .ant-card.nav-card {
    border: ${CONTROL_BORDER}px solid ${PALETTE.controlBorder};
    transition: border-color 0.2s;

    &::after {
      ${edge(PALETTE.controlBorder, CONTROL_BORDER)}
    }
    &:hover,
    a:focus-visible > & {
      border-color: var(--ant-color-primary);
    }
    &:hover::after,
    a:focus-visible > &::after {
      ${edge("var(--ant-color-primary)", CONTROL_BORDER)}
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
