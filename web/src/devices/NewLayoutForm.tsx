import styled from "@emotion/styled";
import { Button, Input, Radio, Typography, type RadioChangeEvent } from "antd";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router";
import { errorMessage, putLayout } from "../api";
import { fitGrid, newLayoutFor, orientationOf, slugify, uniqueId, type Size } from "../layout/fit";
import type { LayoutSummary, LayoutTarget, Orientation } from "../layout/types";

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

/** Saves a layout to the PC under a free id (adding -2, -3, …). Returns its id, or the error. */
async function saveNewLayout(name: string, target: LayoutTarget): Promise<{ id: string } | { error: string }> {
  try {
    const listRes = await fetch("/layouts", { cache: "no-store" });
    if (!listRes.ok) return { error: `HTTP ${listRes.status}` };
    const { layouts } = (await listRes.json()) as { layouts: LayoutSummary[] };
    const id = uniqueId(slugify(name), layouts.map((l) => l.id));
    const saved = await putLayout(newLayoutFor(id, name, target), "new");
    return saved.ok ? { id } : { error: saved.error };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

/** The screen turned to an orientation. */
function oriented(screen: Size, orientation: Orientation): Size {
  const short = Math.min(screen.width, screen.height);
  const long = Math.max(screen.width, screen.height);
  return orientation === "portrait" ? { width: short, height: long } : { width: long, height: short };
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
  const [result, setResult] = useState<{ id: string } | { error: string } | null>(null);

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
    // saveNewLayout doesn't throw: a failure comes back as the error.
    setResult(
      await saveNewLayout(trimmed, {
        width: size.width,
        height: size.height,
        orientation: orientationOf(size),
        deviceId,
        deviceName,
      }),
    );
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
      {result && "id" in result && (
        <Typography.Text>
          Created. <Link to={`/edit/${encodeURIComponent(result.id)}`}>Edit it</Link> ·{" "}
          <Link to={`/view/${encodeURIComponent(result.id)}`}>Open it</Link>
        </Typography.Text>
      )}
      {result && "error" in result && <Typography.Text type="danger">{result.error}</Typography.Text>}
    </Form>
  );
}
