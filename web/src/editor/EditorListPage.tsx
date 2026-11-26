import styled from "@emotion/styled";
import { useCallback, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router";
import { deleteLayout, errorMessage, putLayout } from "../api";
import { Bar, Intro, Main, Muted, Notice, Panel } from "../components/Page";
import { newLayoutFor, orientationOf, slugify, uniqueId, type Size } from "../layout/fit";
import { normalizeLayout } from "../layout/normalize";
import type { Layout, LayoutSummary } from "../layout/types";
import { ActionButton } from "../setup/CheckRow";
import { useDocumentTitle } from "../useDocumentTitle";
import { useLayouts } from "../viewer/useLayouts";
import { Input, SelectField, SmallButton, type Option } from "./controls";

/** Screens to make a blank layout for (CSS px). A paired device's own screen is on /devices. */
const PRESETS: Record<string, { label: string; size: Size }> = {
  "phone-portrait": { label: "Phone, portrait (390×844)", size: { width: 390, height: 844 } },
  "phone-landscape": { label: "Phone, landscape (844×390)", size: { width: 844, height: 390 } },
  "tablet-landscape": { label: "Tablet, landscape (1180×820)", size: { width: 1180, height: 820 } },
  "tablet-portrait": { label: "Tablet, portrait (820×1180)", size: { width: 820, height: 1180 } },
  "pc-1080p": { label: "PC screen, 1080p (1920×1080)", size: { width: 1920, height: 1080 } },
};
type Preset = keyof typeof PRESETS;
const PRESET_OPTIONS: Option<Preset>[] = Object.entries(PRESETS).map(([value, p]) => ({ value, label: p.label }));

const Form = styled.form`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;

  & > input {
    flex: 1;
    min-width: 180px;
  }
  & > select {
    width: auto;
  }
`;

const List = styled.ul`
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;

  & > li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid #2a313b;
    border-radius: 8px;
    background: #0f1216;
  }
  & > li > a:first-of-type {
    flex: 1;
    min-width: 160px;
    color: #e6edf3;
    font-size: 15px;
    text-decoration: none;
  }
  & > li > a:first-of-type:hover {
    color: #58a6ff;
  }
  & small {
    color: #9aa5b1;
  }
`;

/** The "View" link, looking like the buttons next to it. */
const ViewLink = styled(Link)`
  padding: 3px 9px;
  border: 1px solid #3a434f;
  border-radius: 5px;
  background: #21262d;
  color: #e6edf3;
  font-size: 12px;
  text-decoration: none;

  &:hover {
    border-color: #6e7681;
  }
`;

const Note = styled(Muted)`
  margin-top: 8px;
  font-size: 13px;

  & a {
    color: #58a6ff;
  }
`;

const ErrorText = styled.p`
  margin: 8px 0 0;
  color: #ff9492;
`;

async function fetchLayoutJson(id: string): Promise<Layout> {
  const res = await fetch(`/layouts/${encodeURIComponent(id)}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as Layout;
}

/** Saves a layout under a free id made from its name. Returns the id, or throws with the reason. */
async function saveAsNew(layout: Layout, taken: readonly string[]): Promise<string> {
  const id = uniqueId(slugify(layout.name), taken);
  const result = await putLayout({ ...layout, id }, "new");
  if (!result.ok) throw new Error(!result.conflict && result.status === 403 ? "Layouts can only be saved on the PC that runs SC Data Tunnel." : result.error);
  return id;
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function LayoutRow({ layout, taken, onError }: { layout: LayoutSummary; taken: readonly string[]; onError: (error: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (task: () => Promise<void>) => {
      setBusy(true);
      onError(null);
      try {
        await task();
      } catch (e) {
        onError(errorMessage(e));
      } finally {
        setBusy(false);
      }
    },
    [onError],
  );
  const duplicate = useCallback(
    () =>
      run(async () => {
        const source = await fetchLayoutJson(layout.id);
        await saveAsNew({ ...source, name: `${source.name} (copy)` }, taken);
      }),
    [run, layout.id, taken],
  );
  const exportJson = useCallback(
    () =>
      run(async () => {
        const source = await fetchLayoutJson(layout.id);
        download(`${layout.id}.json`, JSON.stringify(source, null, 2));
      }),
    [run, layout.id],
  );
  const remove = useCallback(
    (e: MouseEvent) => {
      e.preventDefault();
      if (!window.confirm(`Delete the layout “${layout.name}”? This can't be undone (export it first to keep a copy).`)) return;
      void run(async () => {
        const error = await deleteLayout(layout.id);
        if (error) throw new Error(error);
      });
    },
    [run, layout.id, layout.name],
  );

  return (
    <li>
      <Link to={`/edit/${encodeURIComponent(layout.id)}`}>
        {layout.name}{" "}
        <small>
          {layout.pages} page{layout.pages === 1 ? "" : "s"}
        </small>
      </Link>
      <ViewLink to={`/view/${encodeURIComponent(layout.id)}`}>View</ViewLink>
      <SmallButton type="button" onClick={duplicate} disabled={busy}>
        Duplicate
      </SmallButton>
      <SmallButton type="button" onClick={exportJson} disabled={busy}>
        Export
      </SmallButton>
      <SmallButton type="button" onClick={remove} disabled={busy}>
        Delete
      </SmallButton>
    </li>
  );
}

/** /edit: the layouts to edit, and new ones (blank for a screen size, or imported from a file). */
export function EditorListPage() {
  useDocumentTitle("SC Data Tunnel – Edit layouts");
  const navigate = useNavigate();
  const { layouts, error: listError } = useLayouts();
  const [name, setName] = useState("My layout");
  const [preset, setPreset] = useState<Preset>("tablet-landscape");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const file = useRef<HTMLInputElement>(null);
  const taken = useMemo(() => layouts?.map((l) => l.id) ?? [], [layouts]);

  const onName = useCallback((e: ChangeEvent<HTMLInputElement>) => setName(e.target.value), []);
  const create = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      const trimmed = name.trim();
      if (!trimmed || !layouts) return;
      setBusy(true);
      setError(null);
      try {
        const size = PRESETS[preset].size;
        const layout = newLayoutFor("", trimmed, { ...size, orientation: orientationOf(size) });
        const id = await saveAsNew(layout, taken);
        void navigate(`/edit/${encodeURIComponent(id)}`);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [name, preset, layouts, taken, navigate],
  );

  const pickFile = useCallback(() => file.current?.click(), []);
  const onFile = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const chosen = e.target.files?.[0];
      e.target.value = "";
      if (!chosen || !layouts) return;
      setError(null);
      setImportWarnings([]);
      try {
        const parsed: unknown = JSON.parse(await chosen.text());
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("The file isn't a layout.");
        const { layout, warnings } = normalizeLayout(parsed);
        const id = await saveAsNew({ ...layout, name: layout.name.trim() || chosen.name.replace(/\.json$/i, "") }, layouts.map((l) => l.id));
        setImportWarnings(warnings);
        if (warnings.length === 0) void navigate(`/edit/${encodeURIComponent(id)}`);
      } catch (err) {
        setError(`Import failed: ${errorMessage(err)}`);
      }
    },
    [layouts, taken, navigate],
  );

  return (
    <>
      <Bar>
        <h1>Edit layouts</h1>
        <nav>
          <Link to="/view">Viewer</Link>
          <Link to="/devices">Devices</Link>
          <Link to="/settings">Settings</Link>
        </nav>
      </Bar>
      <Main>
        <Intro>
          Layouts are stored on the PC, and every paired device sees the same ones. Editing works best on a PC or tablet; saving works on the
          PC that runs SC Data Tunnel.
        </Intro>
        {listError && <Notice>Can't load the layouts ({listError}).</Notice>}

        <Panel>
          <h2>New layout</h2>
          <Form onSubmit={create}>
            <Input type="text" value={name} onChange={onName} aria-label="Layout name" maxLength={80} />
            <SelectField value={preset} options={PRESET_OPTIONS} onChange={setPreset} />
            <ActionButton type="submit" disabled={busy || !name.trim() || !layouts}>
              Create
            </ActionButton>
            <SmallButton type="button" onClick={pickFile} disabled={!layouts}>
              Import a file…
            </SmallButton>
            <input ref={file} type="file" accept="application/json,.json" hidden onChange={onFile} />
          </Form>
          <Note>
            For a paired phone or tablet's exact screen, use <Link to="/devices">New layout…</Link> on the devices page.
          </Note>
          {error && <ErrorText role="alert">{error}</ErrorText>}
          {importWarnings.length > 0 && (
            <Notice style={{ marginTop: 8 }}>
              Imported, with {importWarnings.length} problem{importWarnings.length === 1 ? "" : "s"}: {importWarnings.join(" ")}
            </Notice>
          )}
        </Panel>

        <Panel>
          <h2>Layouts</h2>
          {layouts === null ? (
            <Muted>Loading…</Muted>
          ) : layouts.length === 0 ? (
            <Muted>No layouts yet.</Muted>
          ) : (
            <List>
              {layouts.map((l) => (
                <LayoutRow key={l.id} layout={l} taken={taken} onError={setError} />
              ))}
            </List>
          )}
        </Panel>
      </Main>
    </>
  );
}
