import styled from "@emotion/styled";
import { CONTROL_BORDER } from "../ui/theme";
import { App } from "antd";
import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent, type MouseEvent } from "react";
import { deleteImage, listImages, settle, uploadImage, type ImageInfo } from "../api";
import { iconGlyph, iconImage, imageUrl } from "../layout/icons";
import { Glyph, GLYPH_GROUPS, glyphLabel, isGlyph } from "../widgets/glyphs";
import { layoutUsesImage } from "../widgets/registry";
import type { IconRef } from "../layout/types";
import { Hint, Row, PanelButton, SectionHead } from "./controls";
import { useEditor } from "./store";

// A widget's icon (or a state's): none, a built-in glyph (widgets/glyphs.tsx), or an image
// uploaded to the PC (GET/POST /images).
// Symbols and emoji go in the text instead.

const ACCEPT = "image/png,image/jpeg,image/gif,image/webp,image/svg+xml";

const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(56px, 1fr));
  gap: 6px;
`;

const Tile = styled.div`
  position: relative;
`;

const Pick = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: 1;
  padding: 4px;
  border: ${CONTROL_BORDER}px solid var(--ant-color-border);
  border-radius: var(--ant-border-radius);
  background: var(--ant-color-bg-layout);
  cursor: pointer;

  &[aria-pressed="true"] {
    border-color: var(--ant-color-primary);
    box-shadow: 0 0 0 1px var(--ant-color-primary);
  }
  color: var(--ant-color-text-secondary);
  font-size: 11px;
  text-align: center;

  & > img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }
`;

const Remove = styled.button`
  position: absolute;
  top: -7px;
  right: -7px;
  width: 22px;
  height: 22px;
  padding: 0;
  border: ${CONTROL_BORDER}px solid var(--ant-color-border);
  border-radius: 50%;
  background: var(--ant-color-fill-secondary);
  color: var(--ant-color-text);
  font-size: 11px;
  line-height: 1;
  cursor: pointer;

  &:hover {
    border-color: var(--ant-color-error);
  }
`;

const ErrorText = styled.p`
  margin: 0;
  color: var(--ant-color-error-text);
  font-size: 12px;
`;

const HiddenInput = styled.input`
  display: none;
`;

const GlyphGrid = styled(Grid)`
  grid-template-columns: repeat(auto-fill, minmax(40px, 1fr));
`;

/** A built-in glyph's tile: drawn in the text color, a little inside the tile. */
const GlyphPick = styled(Pick)`
  color: var(--ant-color-text);

  & > span {
    width: 78%;
    height: 78%;
  }
`;

const GroupTitle = styled.div`
  margin-top: 4px;
  color: var(--ant-color-text-secondary);
  font-size: 12px;
`;

interface Props {
  value: IconRef | undefined;
  onChange: (icon: IconRef | undefined) => void;
  /** The tile that clears the icon; for a state, what "no icon" means there. */
  noneLabel?: string;
}

/** Picks an icon: an uploaded image (with upload and remove) or a built-in glyph. */
export function IconField({ value, onChange, noneLabel = "None" }: Props) {
  const { modal } = App.useApp();
  const selected = iconImage(value);
  const glyph = iconGlyph(value);
  const [images, setImages] = useState<ImageInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const layout = useEditor((s) => s.layout);

  const reload = async () => {
    const result = await settle(listImages);
    if (result.ok) setImages(result.value);
    else setError(`Could not load the images: ${result.error}`);
  };
  const loadFirst = useEffectEvent(() => void reload());
  useEffect(() => loadFirst(), []);

  const openFiles = () => fileInput.current?.click();
  const onFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    if (files.length === 0) return;
    setBusy(true);
    setError(null);
    let last: string | undefined;
    for (const file of files) {
      const result = await uploadImage(file);
      if (result.ok) last = result.value.name;
      else setError(`${file.name}: ${result.error}`);
    }
    setBusy(false);
    await reload();
    if (last) onChange({ image: last });
  };

  const onNone = () => onChange(undefined);
  const onPick = (e: MouseEvent<HTMLButtonElement>) => onChange({ image: e.currentTarget.dataset.name! });
  const onGlyph = (e: MouseEvent<HTMLButtonElement>) => {
    const name = e.currentTarget.dataset.glyph;
    if (isGlyph(name)) onChange({ glyph: name });
  };
  const onRemove = (e: MouseEvent<HTMLButtonElement>) => {
    const name = e.currentTarget.dataset.name!;
    const used = layout && layoutUsesImage(layout, name);
    const question = used
      ? "It is removed from the PC. This layout uses it, and so may others: those icons will be blank."
      : "It is removed from the PC. Other layouts that use it will show a blank icon.";
    modal.confirm({
      title: `Remove ${name}?`,
      content: question,
      okText: "Remove",
      okButtonProps: { danger: true },
      onOk: async () => {
        setError(await deleteImage(name));
        if (name === selected) onChange(undefined);
        await reload();
      },
    });
  };

  return (
    <>
      <Row label="Icon">
        {(id) => (
          <>
            <PanelButton id={id} type="button" onClick={openFiles} disabled={busy}>
              {busy ? "Uploading…" : "Upload…"}
            </PanelButton>
            <HiddenInput ref={fileInput} type="file" accept={ACCEPT} multiple onChange={onFiles} />
          </>
        )}
      </Row>
      <Grid role="group" aria-label="Icon">
        <Pick type="button" aria-pressed={!selected && !glyph} onClick={onNone}>
          {noneLabel}
        </Pick>
        {images?.map((img) => (
          <Tile key={img.name}>
            <Pick type="button" data-name={img.name} aria-pressed={img.name === selected} title={img.name} onClick={onPick}>
              <img src={imageUrl(img.name)} alt={img.name} draggable={false} />
            </Pick>
            <Remove type="button" data-name={img.name} aria-label={`Remove ${img.name}`} title="Remove from the PC" onClick={onRemove}>
              ×
            </Remove>
          </Tile>
        ))}
      </Grid>
      {selected && images && !images.some((i) => i.name === selected) && <Hint>{selected} isn't on the PC (any more): the icon shows blank.</Hint>}
      <Hint>PNG, JPEG, GIF, WebP or SVG, up to 1 MB, shared by all layouts. Symbols and emoji go in the text.</Hint>
      {error && <ErrorText role="alert">{error}</ErrorText>}
      <SectionHead>
        <h3>Built-in icons</h3>
      </SectionHead>
      {GLYPH_GROUPS.map(({ group, title, names }) => (
        <div key={group}>
          <GroupTitle id={`glyphs-${group}`}>{title}</GroupTitle>
          <GlyphGrid role="group" aria-labelledby={`glyphs-${group}`}>
            {names.map((name) => (
              <GlyphPick key={name} type="button" data-glyph={name} aria-pressed={name === glyph} aria-label={glyphLabel(name)} title={glyphLabel(name)} onClick={onGlyph}>
                <span>
                  <Glyph name={name} />
                </span>
              </GlyphPick>
            ))}
          </GlyphGrid>
        </div>
      ))}
    </>
  );
}
