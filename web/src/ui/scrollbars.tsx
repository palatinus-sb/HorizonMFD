import { css, Global } from "@emotion/react";
import { PALETTE } from "./theme";

// Scrollbars in the app's colors: thin, a navy track and a blue-tinted thumb (the outlined controls' border color)
// that lights up on hover. Every scrolling area gets them: pages, the editor's panels, popovers, the debug cards.

const THUMB = PALETTE.controlBorder;
const THUMB_HOVER = PALETTE.primary;
const TRACK = PALETTE.background;

const styles = css`
  /* The standard properties (Firefox, Chrome and Edge 121+). Where they are supported, the -webkit- rules below are
     ignored, so the two never fight. */
  @supports (scrollbar-color: auto) {
    * {
      scrollbar-width: thin;
      scrollbar-color: ${THUMB} ${TRACK};
    }
  }

  /* The rest (Safari): the -webkit- pseudo-elements. */
  @supports not (scrollbar-color: auto) {
    ::-webkit-scrollbar {
      width: 10px;
      height: 10px;
    }
    ::-webkit-scrollbar-track,
    ::-webkit-scrollbar-corner {
      background: ${TRACK};
    }
    ::-webkit-scrollbar-thumb {
      border: 2px solid ${TRACK};
      border-radius: 5px;
      background: ${THUMB};
    }
    ::-webkit-scrollbar-thumb:hover {
      background: ${THUMB_HOVER};
    }
  }
`;

/** The scrollbar rules, once for the whole app. */
export function ScrollbarStyles() {
  return <Global styles={styles} />;
}
