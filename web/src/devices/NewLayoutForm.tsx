import styled from "@emotion/styled";
import { useCallback, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router";
import { GUARD_HEADER, errorMessage } from "../api";
import { fitGrid, newLayoutFor, orientationOf, slugify, uniqueId, type Size } from "../layout/fit";
import type { LayoutSummary, LayoutTarget, Orientation } from "../layout/types";
import { ActionButton } from "../setup/CheckRow";

const Form = styled.form`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-top: 8px;
  padding: 10px 12px;
  border: 1px solid #2a313b;
  border-radius: 6px;
  background: #161b22;
  font-size: 13px;

  & input[type="text"] {
    flex: 1;
    min-width: 160px;
    padding: 5px 8px;
    border: 1px solid #3a434f;
    border-radius: 6px;
    background: #0f1216;
    color: inherit;
    font: inherit;
  }
  & label {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  & output {
    color: #9aa5b1;
  }
  & a {
    color: #58a6ff;
  }
`;

const ErrorText = styled.span`
  color: #ff9492;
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
    const res = await fetch(`/layouts/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: { ...GUARD_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify(newLayoutFor(id, name, target)),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      return { error: body.error ?? `HTTP ${res.status}` };
    }
    return { id };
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

/**
 * "New layout for this screen": an empty layout whose grid fits the whole screen, in the chosen
 * orientation, at a touch-friendly cell size (fit.ts). The viewer keeps that orientation (it locks
 * or turns the page). It has no widgets yet; the editor (phase 6) fills it, or the JSON by hand.
 */
export function NewLayoutForm({ deviceName, deviceId, screen, rotatable }: Props) {
  const [orientation, setOrientation] = useState<Orientation>(() => (rotatable ? "landscape" : orientationOf(screen)));
  const [name, setName] = useState(`${deviceName} ${orientation}`);
  const [nameEdited, setNameEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ id: string } | { error: string } | null>(null);

  const size = useMemo(() => (rotatable ? oriented(screen, orientation) : screen), [rotatable, screen, orientation]);
  const grid = useMemo(() => fitGrid(size), [size]);

  const onName = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    setName(e.target.value);
    setNameEdited(true);
  }, []);
  const onOrientation = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const next = e.target.value as Orientation;
      setOrientation(next);
      if (!nameEdited) setName(`${deviceName} ${next}`);
    },
    [deviceName, nameEdited],
  );

  const submit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      const trimmed = name.trim();
      if (!trimmed) return;
      setBusy(true);
      setResult(null);
      try {
        setResult(
          await saveNewLayout(trimmed, {
            width: size.width,
            height: size.height,
            orientation: orientationOf(size),
            deviceId,
            deviceName,
          }),
        );
      } finally {
        setBusy(false);
      }
    },
    [name, size, deviceId, deviceName],
  );

  return (
    <Form onSubmit={submit}>
      <input type="text" value={name} onChange={onName} aria-label="Layout name" maxLength={80} />
      {rotatable && (
        <>
          <label>
            <input type="radio" name="orientation" value="landscape" checked={orientation === "landscape"} onChange={onOrientation} />{" "}
            Landscape
          </label>
          <label>
            <input type="radio" name="orientation" value="portrait" checked={orientation === "portrait"} onChange={onOrientation} />{" "}
            Portrait
          </label>
        </>
      )}
      <output>
        {size.width}×{size.height}: {grid.columns} × {grid.rows} cells
      </output>
      <ActionButton type="submit" disabled={busy || !name.trim()}>
        Create layout
      </ActionButton>
      {result && "id" in result && (
        <span>
          Created. <Link to={`/view/${encodeURIComponent(result.id)}`}>Open it</Link>
        </span>
      )}
      {result && "error" in result && <ErrorText>{result.error}</ErrorText>}
    </Form>
  );
}
