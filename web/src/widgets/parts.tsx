import styled from "@emotion/styled";
import { useState, type CSSProperties, type ElementType, type ReactNode, type SyntheticEvent } from "react";
import { iconGlyph, iconImage, imageUrl } from "../layout/icons";
import type { IconRef, TextAlign, VerticalAlign } from "../layout/types";
import { Glyph, isGlyph } from "./glyphs";
import { useLineRoom } from "./useLineRoom";

// Content pieces the widget looks share: the text lines, the icon, and the physical keys' bezel.

/** A text alignment as flex alignment along the line. */
export const FLEX_ALIGN: Record<TextAlign, string> = { left: "flex-start", center: "center", right: "flex-end" };
/** A vertical alignment as flex alignment across the lines. */
export const FLEX_VALIGN: Record<VerticalAlign, string> = { top: "flex-start", middle: "center", bottom: "flex-end" };

/** The short side of a cell, px, at or above which widget text is drawn at its full size (fitGrid's preferred cell). */
export const FIT_CELL = 88;

/**
 * A length of `px` at full size that shrinks with smaller grid cells, down to 40 %: for a widget's
 * spacing (padding, gaps), so it shrinks along with its text (fitText). The widget's cell is a size
 * container spanning --span-w × --span-h grid cells (viewer/gridParts.tsx), so a big widget shrinks
 * like a small one on the same grid.
 */
export const fitPx = (px: number) => `calc(${px} * max(0.4px, min(1px, min(100cqw / var(--span-w, 1), 100cqh / var(--span-h, 1)) / ${FIT_CELL})))`;

/** A text size of `px` at full size that shrinks with smaller grid cells (fitPx), scaled by the widget's font size (--text-scale). */
export const fitText = (px: number) => `calc(${fitPx(px)} * var(--text-scale, 1))`;

export const Body = styled.div<{ alignTo: TextAlign }>`
  display: flex;
  flex-direction: column;
  align-items: ${(p) => FLEX_ALIGN[p.alignTo]};
  justify-content: center;
  gap: ${fitPx(2)};
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  padding: ${fitPx(4)} ${fitPx(6)};
  overflow: hidden;
  text-align: ${(p) => p.alignTo};
  line-height: 1.2;
`;

export const Main = styled.span`
  font-size: ${fitText(15)};
  font-weight: 600;
  overflow-wrap: anywhere;
`;

export const Sub = styled.span`
  font-size: ${fitText(12)};
  color: var(--theme-muted);
`;

// ---------- Panels: several lines of text in one cell (location, contract, weapons, loadout) ----------

export const Panel = styled.div`
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: ${fitPx(4)};
  box-sizing: border-box;
  padding: ${fitPx(6)} ${fitPx(10)};
  overflow: hidden;
  line-height: 1.25;
`;

/** A panel line with its parts at both ends; the first gives way. */
export const PanelLine = styled.div`
  display: flex;
  flex: none;
  align-items: baseline;
  justify-content: space-between;
  gap: ${fitPx(8)};
  min-width: 0;

  & > :not(:first-of-type) {
    flex: none;
  }
`;

/** A panel's small, dim text: its title, or a caption. */
export const PanelTitle = styled.span`
  min-width: 0;
  overflow: hidden;
  color: var(--theme-muted);
  font-size: ${fitText(12)};
  letter-spacing: 0.1em;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

/** Said instead of a panel's contents while there are none. */
export const PanelEmpty = styled(PanelTitle)`
  align-self: center;
  max-width: 100%;
  opacity: 0.7;
`;

const ListBox = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: ${fitPx(3)};
  min-height: 0;
  overflow: hidden;
  font-size: ${fitText(14)};
  line-height: 1.3;
`;

/** What a list has no room for. */
const More = styled.div`
  flex: none;
  color: var(--theme-muted);
`;

interface LineListProps<T> {
  lines: readonly T[];
  /** What sets the text size (useLineRoom). */
  measureKey: string;
  /** Draws one line, as tall as the list's line height. */
  children: (line: T, index: number) => ReactNode;
  /** Another font size, line height or place than a list of single lines in a panel has. */
  style?: CSSProperties;
  /** Whether the last line says how many don't fit. Default true. */
  more?: boolean;
}

/** A panel's lines, as many as fit it. */
export function LineList<T>({ lines, measureKey, children, style, more = true }: LineListProps<T>) {
  const { boxRef, room } = useLineRoom<HTMLDivElement>(measureKey);
  const shown = room >= lines.length ? lines : lines.slice(0, Math.max(1, more ? room - 1 : room));
  const left = lines.length - shown.length;
  return (
    <ListBox ref={boxRef} style={style}>
      {shown.map(children)}
      {more && left > 0 && room > 1 && <More>+{left} more</More>}
    </ListBox>
  );
}

const IconImage = styled.img`
  display: block;
  max-width: 100%;
  max-height: 45%;
  min-height: 0;
  object-fit: contain;
  pointer-events: none;
`;

/** A built-in glyph as an icon: square, as tall as an image icon may be, in the text color. */
const IconGlyph = styled.span`
  display: block;
  flex: 0 1 auto;
  height: 45%;
  max-width: 100%;
  min-height: 0;
  aspect-ratio: 1;
  pointer-events: none;
`;

const FillImage = styled.img`
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
`;

interface ArtProps {
  icon: IconRef | undefined;
  /** 0–1: fills a glyph that has a gauge in it (glyphs.tsx, hasLevel); others ignore it. */
  level?: number;
  /** What draws an uploaded image. */
  Image?: ElementType;
}

/** An icon's picture, filling its box: the glyph, or the uploaded image (nothing when it can't be loaded, e.g. deleted). */
export function Art({ icon, level, Image = FillImage }: ArtProps) {
  const image = iconImage(icon);
  const glyph = iconGlyph(icon);
  const [failed, setFailed] = useState<string | null>(null);
  const onError = (e: SyntheticEvent<HTMLImageElement>) => setFailed(e.currentTarget.dataset.image ?? null);
  if (isGlyph(glyph)) return <Glyph name={glyph} level={level} />;
  if (!image || failed === image) return null;
  return <Image src={imageUrl(image)} data-image={image} alt="" draggable={false} onError={onError} />;
}

/** Whether the icon draws anything: a glyph or an uploaded image. */
export function hasIcon(icon: IconRef | undefined): boolean {
  return isGlyph(iconGlyph(icon)) || iconImage(icon) !== undefined;
}

/** The icon above a widget's text lines. */
export function Icon({ icon }: { icon: IconRef | undefined }) {
  if (!isGlyph(iconGlyph(icon))) return <Art icon={icon} Image={IconImage} />;
  return (
    <IconGlyph data-glyph>
      <Art icon={icon} />
    </IconGlyph>
  );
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
