import styled from "@emotion/styled";
import { CONTROL_BORDER } from "../ui/theme";
import { App } from "antd";
import { useEffect, useRef, useState, type ChangeEvent, type MouseEvent } from "react";
import { deleteImage, errorMessage, listImages, uploadImage, type ImageInfo } from "../api";
import { iconImage, imageUrl } from "../layout/icons";
import { layoutUsesImage } from "../widgets/registry";
import type { IconRef } from "../layout/types";
import { Hint, Row, PanelButton } from "./controls";
import { useEditor } from "./store";

// A widget's icon (or a state's): none, or an image uploaded to the PC (GET/POST /images).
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

interface Props {
  value: IconRef | undefined;
  onChange: (icon: IconRef | undefined) => void;
  /** The tile that clears the icon; for a state, what "no icon" means there. */
  noneLabel?: string;
}

/** Picks an icon from the uploaded images, with upload and remove. */
export function IconField({ value, onChange, noneLabel = "None" }: Props) {
  const { modal } = App.useApp();
  const selected = iconImage(value);
  const [images, setImages] = useState<ImageInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const layout = useEditor((s) => s.layout);

  const reload = async () => {
    try {
      setImages(await listImages());
    } catch (e) {
      setError(`Could not load the images: ${errorMessage(e)}`);
    }
  };
  useEffect(() => {
    void reload();
  }, [reload]);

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
      if (result.ok) last = result.image.name;
      else setError(`${file.name}: ${result.error}`);
    }
    setBusy(false);
    await reload();
    if (last) onChange({ image: last });
  };

  const onNone = () => onChange(undefined);
  const onPick = (e: MouseEvent<HTMLButtonElement>) => onChange({ image: e.currentTarget.dataset.name! });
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
        <Pick type="button" aria-pressed={!selected} onClick={onNone}>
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
    </>
  );
}
