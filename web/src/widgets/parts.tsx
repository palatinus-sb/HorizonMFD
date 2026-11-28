import styled from "@emotion/styled";
import { useState, type SyntheticEvent } from "react";
import { iconImage, imageUrl } from "../layout/icons";
import type { IconRef, TextAlign } from "../layout/types";

// Content pieces the widget looks share: the text lines and the icon.

const FLEX_ALIGN: Record<TextAlign, string> = { left: "flex-start", center: "center", right: "flex-end" };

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
