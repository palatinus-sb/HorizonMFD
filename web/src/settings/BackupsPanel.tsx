import { App, Button, Card, Flex, Table, Typography, type TableColumnsType } from "antd";
import { useEffect, useEffectEvent, useState } from "react";
import { GUARD_HEADER, settle } from "../api";
import { SETTING_LABELS, type SettingName } from "./useSettings";

// GET/POST /settings/backups, POST /settings/backups/open-folder, POST /settings/backups/{name}/restore
// (server/src/ScDataTunnel.Core/Http/BackupEndpoints.cs, Backup/BackupService.cs).

interface Backup {
  name: string;
  size: number;
  createdAt: string;
}

interface BackupsInfo {
  folder: string;
  canOpenFolder: boolean;
  backups: Backup[];
}

interface Restored {
  restartRequired: string[];
  layouts: number;
  images: number;
  /** Settings the backup changed that decide who can reach the app and where key presses go. */
  securityChanges: SettingName[];
  /** The backup made of what was there before. */
  previous: string;
}

type Message = { ok: boolean; text: string };

async function request<T>(path: string, method: "GET" | "POST"): Promise<T> {
  const res = await fetch(path, method === "GET" ? { cache: "no-store" } : { method, headers: GUARD_HEADER });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body;
}

function size(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

interface Props {
  /** After a restore: settings.json was replaced. */
  onRestored: () => void;
}

/** Settings → Backups: zips of the layouts and settings in Documents, made and restored by hand. */
export function BackupsPanel({ onRestored }: Props) {
  const { modal, notification } = App.useApp();
  const [info, setInfo] = useState<BackupsInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const notify = ({ ok, text }: Message) => notification.open({ type: ok ? "success" : "error", title: text });

  const load = async () => {
    const result = await settle(() => request<BackupsInfo>("/settings/backups", "GET"));
    if (result.ok) setInfo(result.value);
    else notify({ ok: false, text: `Could not list the backups: ${result.error}` });
  };

  const loadFirst = useEffectEvent(() => void load());
  useEffect(() => loadFirst(), []);

  const backUp = async () => {
    setBusy(true);
    const result = await settle(() => request<{ backup: Backup }>("/settings/backups", "POST"));
    setBusy(false);
    notify(result.ok ? { ok: true, text: `Saved ${result.value.backup.name}.` } : { ok: false, text: `Not backed up: ${result.error}` });
    await load();
  };

  const openFolder = async () => {
    const result = await settle(() => request("/settings/backups/open-folder", "POST"));
    if (!result.ok) notify({ ok: false, text: result.error });
  };

  const restore = async (backup: Backup) => {
    setBusy(true);
    const result = await settle(() => request<Restored>(`/settings/backups/${encodeURIComponent(backup.name)}/restore`, "POST"));
    setBusy(false);
    // A restore backs up what was there first, also when it then fails.
    await load();
    if (!result.ok) {
      notify({ ok: false, text: result.error });
      return;
    }
    const { layouts, images, securityChanges, previous } = result.value;
    if (securityChanges.length > 0) {
      notification.warning({
        title: "The backup changed security settings",
        description: `Check these on this page: ${securityChanges.map((name) => SETTING_LABELS[name]).join(", ")}.`,
        duration: 0,
      });
    }
    notify({ ok: true, text: `Restored ${backup.name}: ${layouts} layout${layouts === 1 ? "" : "s"} and ${images} image${images === 1 ? "" : "s"}. What was there before is in ${previous}.` });
    onRestored();
  };

  const askRestore = (backup: Backup) => {
    modal.confirm({
      title: "Restore this backup?",
      content: `All current layouts, images and settings are replaced with the ones from ${new Date(backup.createdAt).toLocaleString()}. Layouts made since then are deleted. What you have now is backed up first, so you can go back.`,
      okText: "Restore",
      okButtonProps: { danger: true },
      onOk: () => void restore(backup),
    });
  };

  const columns: TableColumnsType<Backup> = [
    { title: "Backup", key: "createdAt", render: (_, b) => <span title={b.name}>{new Date(b.createdAt).toLocaleString()}</span> },
    { title: "Size", key: "size", render: (_, b) => size(b.size) },
    {
      key: "restore",
      align: "right",
      render: (_, b) => (
        <Button danger onClick={() => askRestore(b)} disabled={busy}>
          Restore…
        </Button>
      ),
    },
  ];

  return (
    <Card title="Backups">
      <Flex vertical gap={12}>
        <Flex wrap gap={8}>
          <Button type="primary" onClick={backUp} loading={busy}>
            {busy ? "Working…" : "Back up now"}
          </Button>
          {info?.canOpenFolder && <Button onClick={openFolder}>Open folder</Button>}
        </Flex>
        <Typography.Text type="secondary">
          A backup holds the layouts, their images and the settings. Paired devices aren't included; pair them again after moving to another PC. Backups are made when you
          ask and before a restore, and uninstalling keeps them.
        </Typography.Text>
        {info && (
          <Table<Backup>
            rowKey="name"
            columns={columns}
            dataSource={info.backups}
            pagination={false}
            locale={{ emptyText: "No backups yet." }}
          />
        )}
        {info && (
          <Typography.Text type="secondary">
            Folder: <Typography.Text code>{info.folder}</Typography.Text>
          </Typography.Text>
        )}
      </Flex>
    </Card>
  );
}
