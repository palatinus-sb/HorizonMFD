import { useEffect, useState } from "react";
import { GUARD_HEADER, settle } from "../api";
import { Banner, Muted, Panel } from "../components/Page";
import { Hint } from "../editor/controls";
import { ConfirmDialog } from "../setup/ConfirmDialog";
import { Button, ButtonRow, Fields, List } from "./parts";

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
}

type Message = { ok: boolean; text: string } | null;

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
  const [info, setInfo] = useState<BackupsInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const [confirming, setConfirming] = useState<Backup | null>(null);

  const load = async () => {
    const result = await settle(() => request<BackupsInfo>("/settings/backups", "GET"));
    if (result.ok) setInfo(result.value);
    else setMessage({ ok: false, text: `Could not list the backups: ${result.error}` });
  };

  useEffect(() => {
    void load();
  }, []);

  const backUp = async () => {
    setBusy(true);
    setMessage(null);
    const result = await settle(() => request<{ backup: Backup }>("/settings/backups", "POST"));
    setBusy(false);
    setMessage(result.ok ? { ok: true, text: `Saved ${result.value.backup.name}.` } : { ok: false, text: `Not backed up: ${result.error}` });
    await load();
  };

  const openFolder = async () => {
    const result = await settle(() => request("/settings/backups/open-folder", "POST"));
    if (!result.ok) setMessage({ ok: false, text: result.error });
  };

  const askRestore = (backup: Backup) => setConfirming(backup);
  const cancel = () => setConfirming(null);
  const restore = async () => {
    const backup = confirming;
    setConfirming(null);
    if (!backup) return;
    setBusy(true);
    setMessage(null);
    const result = await settle(() => request<Restored>(`/settings/backups/${encodeURIComponent(backup.name)}/restore`, "POST"));
    setBusy(false);
    if (!result.ok) {
      setMessage({ ok: false, text: result.error });
      return;
    }
    const { layouts, images } = result.value;
    setMessage({ ok: true, text: `Restored ${backup.name}: ${layouts} layout${layouts === 1 ? "" : "s"} and ${images} image${images === 1 ? "" : "s"}.` });
    onRestored();
  };

  return (
    <Panel>
      <h2>Backups</h2>
      <Fields>
        {message && (
          <Banner ok={message.ok} role={message.ok ? "status" : "alert"}>
            <span>{message.text}</span>
          </Banner>
        )}
        <ButtonRow>
          <Button type="button" data-primary onClick={backUp} disabled={busy}>
            {busy ? "Working…" : "Back up now"}
          </Button>
          {info?.canOpenFolder && (
            <Button type="button" onClick={openFolder}>
              Open folder
            </Button>
          )}
        </ButtonRow>
        <Hint>
          A backup holds the layouts, their images and the settings. Paired devices aren't included; pair them again after moving to another PC. Backups are only made when you ask, and
          uninstalling keeps them.
        </Hint>
        {info && info.backups.length > 0 && (
          <List>
            <thead>
              <tr>
                <th>Backup</th>
                <th>Size</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {info.backups.map((b) => (
                <BackupRow key={b.name} backup={b} busy={busy} onRestore={askRestore} />
              ))}
            </tbody>
          </List>
        )}
        {info && info.backups.length === 0 && <Muted>No backups yet.</Muted>}
        {info && (
          <Muted>
            Folder: <code>{info.folder}</code>
          </Muted>
        )}
      </Fields>
      {confirming && (
        <ConfirmDialog
          title="Restore this backup?"
          message={`All current layouts, images and settings are replaced with the ones from ${new Date(confirming.createdAt).toLocaleString()}. Layouts made since then are deleted. Back up now first to keep them.`}
          confirmLabel="Restore"
          danger
          onConfirm={restore}
          onCancel={cancel}
        />
      )}
    </Panel>
  );
}

function BackupRow({ backup, busy, onRestore }: { backup: Backup; busy: boolean; onRestore: (backup: Backup) => void }) {
  const restore = () => onRestore(backup);
  return (
    <tr>
      <td title={backup.name}>{new Date(backup.createdAt).toLocaleString()}</td>
      <td>{size(backup.size)}</td>
      <td>
        <Button type="button" data-danger onClick={restore} disabled={busy}>
          Restore…
        </Button>
      </td>
    </tr>
  );
}
