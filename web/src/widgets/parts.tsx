import styled from "@emotion/styled";
import { useState, type SyntheticEvent } from "react";
import { iconImage, imageUrl } from "../layout/icons";
import type { IconRef, TextAlign, VerticalAlign } from "../layout/types";

// Content pieces the widget looks share: the text lines, the icon, and the physical keys' bezel.

/** A text alignment as flex alignment along the line. */
export const FLEX_ALIGN: Record<TextAlign, string> = { left: "flex-start", center: "center", right: "flex-end" };
/** A vertical alignment as flex alignment across the lines. */
export const FLEX_VALIGN: Record<VerticalAlign, string> = { top: "flex-start", middle: "center", bottom: "flex-end" };

export const Body = styled.div<{ alignTo: TextAlign }>`
  display: flex;
  flex-direction: column;
  align-items: ${(p) => FLEX_ALIGN[p.alignTo]};
  justify-content: center;
  gap: 2px;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  padding: 4px 6px;
  overflow: hidden;
  text-align: ${(p) => p.alignTo};
  line-height: 1.2;
`;

export const Main = styled.span`
  font-size: calc(15px * var(--text-scale, 1));
  font-weight: 600;
  overflow-wrap: anywhere;
`;

export const Sub = styled.span`
  font-size: calc(12px * var(--text-scale, 1));
  color: var(--theme-muted);
`;

const IconImage = styled.img`
  display: block;
  max-width: 100%;
  max-height: 45%;
  min-height: 0;
  object-fit: contain;
  pointer-events: none;
`;

/** The icon: an uploaded image (hidden when it can't be loaded, e.g. deleted). */
export function Icon({ icon }: { icon: IconRef | undefined }) {
  const image = iconImage(icon);
  const [failed, setFailed] = useState<string | null>(null);
  const onError = (e: SyntheticEvent<HTMLImageElement>) => setFailed(e.currentTarget.dataset.image ?? null);
  if (!image || failed === image) return null;
  return <IconImage src={imageUrl(image)} data-image={image} alt="" draggable={false} onError={onError} />;
}

// ---------- Physical keys ----------

/** Fits a physical key in its cell: --k is the key's side (its short side, for a key that fills the cell). */
export const KeyFit = styled.div`
  position: absolute;
  inset: 3px;
  display: grid;
  place-items: center;
  container-type: size;
`;

/** The raised bezel of the physical keys: square, or filling the cell with `data-fill`. */
export const KeyBezel = styled.div`
  --k: min(100cqw, 100cqh);
  position: relative;
  box-sizing: border-box;
  width: var(--k);
  height: var(--k);
  &[data-fill="true"] {
    width: 100%;
    height: 100%;
  }
  padding: calc(var(--k) * 0.06);
  border-radius: calc(var(--k) * 0.07);
  background: linear-gradient(180deg, #2a2e33, #15171a);
  box-shadow: 0 0 0 1px #050607, 0 calc(var(--k) * 0.045) 0 #050607, 0 calc(var(--k) * 0.08) calc(var(--k) * 0.14) rgb(0 0 0 / 0.6), inset 0 1px 0 rgb(255 255 255 / 0.1);
  transition: transform 70ms, box-shadow 70ms;

  &[data-held="true"] {
    transform: translateY(calc(var(--k) * 0.035));
    box-shadow: 0 0 0 1px #050607, 0 calc(var(--k) * 0.01) 0 #050607, 0 2px 4px rgb(0 0 0 / 0.6), inset 0 1px 0 rgb(255 255 255 / 0.06);
  }
  /* A press that didn't reach the game (the cell's data-rejected). */
  [data-rejected="true"] & {
    box-shadow: 0 0 0 2px var(--press-rejected, var(--theme-rejected));
  }
`;

/** The key's face inside the bezel. */
export const KeyCap = styled.div`
  position: relative;
  height: 100%;
  border-radius: 3px;
  background: radial-gradient(circle at 50% 30%, #1c1f23, #0c0d0f);
  box-shadow: inset 0 2px 4px rgb(0 0 0 / 0.8);
`;
