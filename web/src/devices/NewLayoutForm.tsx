import styled from "@emotion/styled";
import { Button, Input, Radio, Typography, type RadioChangeEvent } from "antd";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router";
import { listLayouts, saveNewLayout, settle, type Settled } from "../api";
import { fitGrid, newLayoutFor, orientationOf, oriented, type Size } from "../layout/fit";
import type { Orientation } from "../layout/types";

const Form = styled.form`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-top: 8px;
  padding: 10px 12px;
  border: 1px solid var(--ant-color-border);
  border-radius: var(--ant-border-radius);
  background: var(--ant-color-fill-quaternary);

  & > input {
    flex: 1;
    min-width: 160px;
  }
`;

interface Props {
  /** The device's name, for the layout name and the "made for" hint. */
  deviceName: string;
  deviceId?: string;
  /** The whole screen, in either orientation. */
  screen: Size;
  /** Offer portrait and landscape (a phone or tablet); otherwise the screen is used as it is. */
  rotatable: boolean;
}

const ORIENTATIONS = [
  { value: "landscape", label: "Landscape" },
  { value: "portrait", label: "Portrait" },
];

/**
 * "New layout for this screen": an empty layout whose grid fits the screen (below the viewer's toolbar), in the chosen
 * orientation, at a touch-friendly cell size (fit.ts). The viewer keeps that orientation (it locks
 * or turns the page). It has no widgets yet; the editor (/edit) fills it.
 */
export function NewLayoutForm({ deviceName, deviceId, screen, rotatable }: Props) {
  const [orientation, setOrientation] = useState<Orientation>(() => (rotatable ? "landscape" : orientationOf(screen)));
  const [name, setName] = useState(`${deviceName} ${orientation}`);
  const [nameEdited, setNameEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Settled<string> | null>(null);

  const size = rotatable ? oriented(screen, orientation) : screen;
  const grid = fitGrid(size);

  const onName = (e: ChangeEvent<HTMLInputElement>) => {
    setName(e.target.value);
    setNameEdited(true);
  };
  const onOrientation = (e: RadioChangeEvent) => {
    const next = e.target.value as Orientation;
    setOrientation(next);
    if (!nameEdited) setName(`${deviceName} ${next}`);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setBusy(true);
    setResult(null);
    const layout = newLayoutFor("", trimmed, { ...size, orientation: orientationOf(size), deviceId, deviceName });
    setResult(await settle(async () => saveNewLayout(layout, (await listLayouts()).map((l) => l.id))));
    setBusy(false);
  };

  return (
    <Form onSubmit={submit}>
      <Input value={name} onChange={onName} aria-label="Layout name" maxLength={80} />
      {rotatable && <Radio.Group optionType="button" options={ORIENTATIONS} value={orientation} onChange={onOrientation} />}
      <Typography.Text type="secondary">
        {size.width}×{size.height}: {grid.columns} × {grid.rows} cells
      </Typography.Text>
      <Button type="primary" htmlType="submit" loading={busy} disabled={!name.trim()}>
        Create layout
      </Button>
      {result?.ok && (
        <Typography.Text>
          Created. <Link to={`/edit/${encodeURIComponent(result.value)}`}>Edit it</Link> ·{" "}
          <Link to={`/view/${encodeURIComponent(result.value)}`}>Open it</Link>
        </Typography.Text>
      )}
      {result && !result.ok && <Typography.Text type="danger">{result.error}</Typography.Text>}
    </Form>
  );
}
