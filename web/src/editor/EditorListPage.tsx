import { DeleteOutlined, PlusOutlined, UploadOutlined } from "@ant-design/icons";
import { App, Button, Card, Empty, Flex, List, Spin, Typography, Upload } from "antd";
import { useState } from "react";
import { useNavigate } from "react-router";
import { deleteLayout, putLayout, settle } from "../api";
import { newLayoutFor, orientationOf, slugify, uniqueId } from "../layout/fit";
import { normalizeLayout } from "../layout/normalize";
import type { Layout, LayoutSummary } from "../layout/types";
import { AppShell, Intro } from "../ui/AppShell";
import { LinkButton } from "../ui/LinkButton";
import { LinkRow, RowLink } from "../ui/LinkRow";
import { useNotice } from "../ui/notices";
import { useDocumentTitle } from "../useDocumentTitle";
import { useLayouts } from "../viewer/useLayouts";
import { layoutKeys } from "./actions";
import { NewLayoutModal, type NewLayoutRequest } from "./NewLayoutModal";

/** How many keys the note after an import names. */
const MAX_LISTED_KEYS = 30;

async function fetchLayoutJson(id: string): Promise<Layout> {
  const res = await fetch(`/layouts/${encodeURIComponent(id)}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as Layout;
}

/** Saves a layout under a free id made from its name. Returns the id, or throws with the reason. */
async function saveAsNew(layout: Layout, taken: readonly string[]): Promise<string> {
  const id = uniqueId(slugify(layout.name), taken);
  const result = await putLayout({ ...layout, id }, "new");
  if (!result.ok) throw new Error(!result.conflict && result.status === 403 ? "Layouts can only be saved on the PC that runs StarMFD." : result.error);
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
      await saveAsNew({ ...source, name: `${source.name} (copy)` }, taken);
    });
  const exportJson = () =>
    run(async () => {
      const source = await fetchLayoutJson(layout.id);
      download(`${layout.id}.json`, JSON.stringify(source, null, 2));
    });
  const remove = () => {
    modal.confirm({
      title: `Delete the layout “${layout.name}”?`,
      content: "This can't be undone (export it first to keep a copy).",
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: () =>
        void run(async () => {
          const error = await deleteLayout(layout.id);
          if (error) throw new Error(error);
        }),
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
        <Button key="export" onClick={exportJson} disabled={busy}>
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

/** /edit: the layouts to edit, and new ones (blank for a screen size, or imported from a file). */
export function EditorListPage() {
  useDocumentTitle("StarMFD – Edit layouts");
  const navigate = useNavigate();
  const { layouts, error: listError } = useLayouts();
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const taken = layouts?.map((l) => l.id) ?? [];
  const { notification } = App.useApp();
  useNotice(notification, "edit-list-load", listError ? { tone: "warning", title: `Can't load the layouts (${listError}).` } : null);
  useNotice(notification, "edit-list-error", error ? { tone: "error", title: error } : null);
  useNotice(
    notification,
    "edit-list-import",
    importWarnings.length > 0
      ? {
          tone: "warning",
          title: `Imported, with ${importWarnings.length} problem${importWarnings.length === 1 ? "" : "s"}`,
          description: (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {importWarnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ),
          sig: importWarnings.join("\n"),
        }
      : null,
  );

  const openCreate = () => setCreating(true);
  const closeCreate = () => setCreating(false);
  // The modal stays open on a failure, with what was entered, so it can be tried again.
  const create = async ({ name, screen, grid, device }: NewLayoutRequest) => {
    if (!layouts) return;
    setBusy(true);
    setError(null);
    const layout = newLayoutFor("", name, { ...screen, orientation: orientationOf(screen), ...device }, grid);
    const saved = await settle(() => saveAsNew(layout, taken));
    setBusy(false);
    if (saved.ok) {
      setCreating(false);
      void navigate(`/edit/${encodeURIComponent(saved.value)}`);
    }
    else setError(saved.error);
  };

  const importFile = async (chosen: File) => {
    if (!layouts) return;
    setError(null);
    setImportWarnings([]);
    const ids = layouts.map((l) => l.id);
    const imported = await settle(async () => {
      const parsed: unknown = JSON.parse(await chosen.text());
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("The file isn't a layout.");
      const { layout, warnings } = normalizeLayout(parsed);
      const id = await saveAsNew({ ...layout, name: layout.name.trim() || chosen.name.replace(/\.json$/i, "") }, ids);
      return { id, name: layout.name, warnings, keys: layoutKeys(layout) };
    });
    if (!imported.ok) {
      setError(`Import failed: ${imported.error}`);
      return;
    }
    const { name, keys } = imported.value;
    if (keys.length > 0) {
      // Someone else's layout presses keys on this PC: say which before the first button is used.
      notification.info({
        title: `“${name}” has buttons that press keys`,
        description: `${keys.slice(0, MAX_LISTED_KEYS).join(", ")}${keys.length > MAX_LISTED_KEYS ? ` and ${keys.length - MAX_LISTED_KEYS} more` : ""}. Check them if the layout isn't yours.`,
        duration: 15,
      });
    }
    setImportWarnings(imported.value.warnings);
    if (imported.value.warnings.length === 0) void navigate(`/edit/${encodeURIComponent(imported.value.id)}`);
  };
  // Read here, never uploaded by antd.
  const beforeUpload = (file: File) => {
    void importFile(file);
    return Upload.LIST_IGNORE;
  };

  return (
    <AppShell title="Edit layouts">
      <Intro>
        Layouts are stored on the PC, and every paired device sees the same ones. Editing works best on a PC or tablet; saving works on the PC that runs StarMFD.
      </Intro>
      <Flex vertical gap={16}>
        {/* Just the header: its buttons are the card. */}
        <Card
          title="New layout"
          styles={{ body: { display: "none" } }}
          extra={
            <Flex gap={8}>
              <Button type="primary" icon={<PlusOutlined />} onClick={openCreate} disabled={!layouts}>
                Create
              </Button>
              <Upload accept="application/json,.json" showUploadList={false} beforeUpload={beforeUpload} disabled={!layouts}>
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
            <List dataSource={layouts} rowKey="id" renderItem={(l) => <LayoutRow layout={l} taken={taken} onError={setError} />} />
          )}
        </Card>
      </Flex>
      <NewLayoutModal open={creating} busy={busy} onCreate={create} onCancel={closeCreate} />
    </AppShell>
  );
}
