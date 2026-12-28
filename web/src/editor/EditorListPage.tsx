import { AppstoreAddOutlined, DeleteOutlined, PlusOutlined, UploadOutlined } from "@ant-design/icons";
import { App, Button, Card, Empty, Flex, List, Spin, Typography, Upload } from "antd";
import { useState } from "react";
import { useNavigate } from "react-router";
import { deleteLayout, requestJson, saveNewLayout, settle } from "../api";
import { newLayoutFor, orientationOf } from "../layout/fit";
import type { Layout, LayoutSummary } from "../layout/types";
import { AppShell, Intro } from "../ui/AppShell";
import { LinkButton } from "../ui/LinkButton";
import { LinkRow, RowLink } from "../ui/LinkRow";
import { useNotice } from "../ui/notices";
import { useDocumentTitle } from "../useDocumentTitle";
import { useLayouts } from "../viewer/useLayouts";
import { exportLayout, importLayout } from "./layoutFile";
import { NewLayoutModal, type NewLayoutRequest } from "./NewLayoutModal";
import { SamplesModal } from "./SamplesModal";

/** How many keys, and how many game actions, the note after an import names. */
const MAX_LISTED = 30;

function listed(names: string[]): string {
  return `${names.slice(0, MAX_LISTED).join(", ")}${names.length > MAX_LISTED ? ` and ${names.length - MAX_LISTED} more` : ""}`;
}

/** What an imported layout's buttons do on this PC, or null when they do nothing. */
function importNote(name: string, keys: string[], gameActions: string[]) {
  const does = [keys.length > 0 && "press keys", gameActions.length > 0 && "trigger game actions"].filter(Boolean).join(" and ");
  if (!does) return null;
  return {
    title: `“${name}” has buttons that ${does}`,
    description: (
      <>
        {keys.length > 0 && <div>Keys: {listed(keys)}.</div>}
        {gameActions.length > 0 && <div>Game actions: {listed(gameActions)}.</div>}
        <div>Check them if the layout isn’t yours.</div>
      </>
    ),
    duration: 15,
  };
}

function fetchLayoutJson(id: string): Promise<Layout> {
  return requestJson<Layout>(`/layouts/${encodeURIComponent(id)}`);
}

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** What went wrong with a file that was still imported or exported. */
interface FileProblems {
  done: "Imported" | "Exported";
  warnings: string[];
}

interface LayoutRowProps {
  layout: LayoutSummary;
  taken: readonly string[];
  onError: (error: string | null) => void;
  onProblems: (problems: FileProblems) => void;
}

function LayoutRow({ layout, taken, onError, onProblems }: LayoutRowProps) {
  const { modal } = App.useApp();
  const [busy, setBusy] = useState(false);
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    onError(null);
    const result = await settle(task);
    if (!result.ok) onError(result.error);
    setBusy(false);
  };
  const duplicate = () =>
    run(async () => {
      const source = await fetchLayoutJson(layout.id);
      await saveNewLayout({ ...source, name: `${source.name} (copy)` }, taken);
    });
  const exportFile = () =>
    run(async () => {
      const { fileName, blob, warnings } = await exportLayout(layout.id);
      download(fileName, blob);
      onProblems({ done: "Exported", warnings });
    });
  const remove = () => {
    modal.confirm({
      title: `Delete the layout “${layout.name}”?`,
      content: "This can't be undone (export it first to keep a copy).",
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: () =>
        void run(() => deleteLayout(layout.id)),
    });
  };

  return (
    <LinkRow
      actions={[
        <LinkButton key="view" to={`/view/${encodeURIComponent(layout.id)}`}>
          View
        </LinkButton>,
        <Button key="duplicate" onClick={duplicate} disabled={busy}>
          Duplicate
        </Button>,
        <Button key="export" onClick={exportFile} disabled={busy}>
          Export
        </Button>,
        <Button key="delete" danger icon={<DeleteOutlined />} onClick={remove} disabled={busy} aria-label={`Delete ${layout.name}`} />,
      ]}
    >
      <RowLink className="row-link" to={`/edit/${encodeURIComponent(layout.id)}`}>
        {layout.name}
      </RowLink>
      <Typography.Text type="secondary">
        {layout.pages} page{layout.pages === 1 ? "" : "s"}
      </Typography.Text>
    </LinkRow>
  );
}

/** /edit: the layouts to edit, and new ones (blank for a screen size, a bundled sample, or imported from a file). */
export function EditorListPage() {
  useDocumentTitle("HorizonMFD – Edit layouts");
  const navigate = useNavigate();
  const { layouts, error: listError } = useLayouts();
  const [creating, setCreating] = useState(false);
  const [choosingSample, setChoosingSample] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<FileProblems | null>(null);
  const taken = layouts?.map((l) => l.id) ?? [];
  const { notification } = App.useApp();
  useNotice(notification, "edit-list-load", listError ? { tone: "warning", title: `Can't load the layouts (${listError}).` } : null);
  useNotice(notification, "edit-list-error", error ? { tone: "error", title: error } : null);
  useNotice(
    notification,
    "edit-list-file",
    problems && problems.warnings.length > 0
      ? {
          tone: "warning",
          title: `${problems.done}, with ${problems.warnings.length} problem${problems.warnings.length === 1 ? "" : "s"}`,
          description: (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {problems.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ),
          sig: problems.warnings.join("\n"),
        }
      : null,
  );

  const openCreate = () => setCreating(true);
  const closeCreate = () => setCreating(false);
  const openSamples = () => setChoosingSample(true);
  const closeSamples = () => setChoosingSample(false);
  /** Saves a new layout and opens it in the editor. False when it couldn't be saved. */
  const saveAndOpen = async (layout: Layout): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const saved = await settle(() => saveNewLayout(layout, taken));
    setBusy(false);
    if (saved.ok) void navigate(`/edit/${encodeURIComponent(saved.value)}`);
    else setError(saved.error);
    return saved.ok;
  };
  // The modal stays open on a failure, with what was entered, so it can be tried again.
  const create = async ({ name, screen, grid, device }: NewLayoutRequest) => {
    if (!layouts) return;
    if (await saveAndOpen(newLayoutFor("", name, { ...screen, orientation: orientationOf(screen), ...device }, grid))) setCreating(false);
  };
  const addSample = async (sample: Layout) => {
    if (await saveAndOpen(sample)) setChoosingSample(false);
  };

  const importFile = async (chosen: File) => {
    if (!layouts) return;
    setError(null);
    setProblems(null);
    const ids = layouts.map((l) => l.id);
    const imported = await settle(() => importLayout(chosen, ids));
    if (!imported.ok) {
      setError(`Import failed: ${imported.error}`);
      return;
    }
    const { id, name, warnings, keys, gameActions } = imported.value;
    // Someone else's layout acts on this PC: say how before the first button is used.
    const note = importNote(name, keys, gameActions);
    if (note) notification.info(note);
    setProblems({ done: "Imported", warnings });
    if (warnings.length === 0) void navigate(`/edit/${encodeURIComponent(id)}`);
  };
  // Read here, never uploaded by antd.
  const beforeUpload = (file: File) => {
    void importFile(file);
    return Upload.LIST_IGNORE;
  };

  return (
    <AppShell title="Edit layouts">
      <Intro>
        Layouts are stored on the PC, and every paired device sees the same ones. Editing works best on a PC or tablet; saving works on the PC that runs HorizonMFD.
      </Intro>
      <Flex vertical gap={16}>
        {/* Just the header: its buttons are the card. */}
        <Card
          title="New layout"
          styles={{ body: { display: "none" } }}
          extra={
            <Flex gap={8} wrap justify="end">
              <Button type="primary" icon={<PlusOutlined />} onClick={openCreate} disabled={!layouts}>
                Create
              </Button>
              <Button icon={<AppstoreAddOutlined />} onClick={openSamples} disabled={!layouts}>
                Add a sample
              </Button>
              <Upload accept="application/json,.json,application/zip,.zip" showUploadList={false} beforeUpload={beforeUpload} disabled={!layouts}>
                <Button icon={<UploadOutlined />} disabled={!layouts}>
                  Import
                </Button>
              </Upload>
            </Flex>
          }
        />

        <Card title="Layouts">
          {layouts === null ? (
            <Spin />
          ) : layouts.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No layouts yet." />
          ) : (
            <List dataSource={layouts} rowKey="id" renderItem={(l) => <LayoutRow layout={l} taken={taken} onError={setError} onProblems={setProblems} />} />
          )}
        </Card>
      </Flex>
      <NewLayoutModal open={creating} busy={busy} onCreate={create} onCancel={closeCreate} />
      <SamplesModal open={choosingSample} busy={busy} onAdd={addSample} onCancel={closeSamples} />
    </AppShell>
  );
}
