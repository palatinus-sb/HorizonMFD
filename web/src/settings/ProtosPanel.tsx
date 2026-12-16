import { App, Button, Card, Flex, Spin, Table, Typography, type TableColumnsType } from "antd";
import { useEffect, useState } from "react";
import { GUARD_HEADER, settle } from "../api";
import { useNotice } from "../ui/notices";
import type { ProtoSourceMode } from "./useSettings";

// GET /settings/protos, POST /settings/protos/reextract, GET /settings/protos/export
// (server/src/ScDataTunnel.Core/Http/ProtoSettingsEndpoints.cs).

interface ProtoBuild {
  channel: string;
  buildKey: string;
  branch: string | null;
  changelist: string | null;
}

interface CachedBuild extends ProtoBuild {
  version: string | null;
  origin: string;
  savedAt: string;
}

interface ProtosInfo {
  source: string;
  /** The active channel's Settings → Telemetry source, as running. */
  mode: ProtoSourceMode;
  build: ProtoBuild | null;
  extracting: boolean;
  lastError: string | null;
  lastExtractedAt: string | null;
  install: { channel: string; exePath: string } | null;
  cached: CachedBuild[];
  cacheDir: string;
}

const SOURCES: Record<string, string> = {
  reflection: "Read from the running game",
  cache: "Taken from the game's exe earlier (cached)",
  extracted: "Taken from the game's exe",
  bundled: "Bundled with StarMFD (may be older than the game)",
};

const MODES: Record<ProtoSourceMode, string> = {
  auto: "automatic",
  reflection: "the running game only",
  exe: "the game exe only",
  bundled: "the bundled protos only",
};

const ORIGINS: Record<string, string> = {
  reflection: "running game",
  extracted: "game exe",
};

function buildName(build: ProtoBuild): string {
  const name = `${build.channel} ${build.branch ?? build.buildKey}`;
  return build.changelist ? `${name} (changelist ${build.changelist})` : name;
}

async function fetchProtos(): Promise<ProtosInfo> {
  const res = await fetch("/settings/protos", { cache: "no-store" });
  const body = (await res.json().catch(() => ({}))) as ProtosInfo & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body;
}

async function postReextract(): Promise<void> {
  const res = await fetch("/settings/protos/reextract", { method: "POST", headers: GUARD_HEADER });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
}

const COLUMNS: TableColumnsType<CachedBuild> = [
  { title: "Cached build", key: "build", render: (_, c) => buildName(c) },
  { title: "From", key: "origin", render: (_, c) => ORIGINS[c.origin] ?? c.origin },
  { title: "Saved", key: "savedAt", render: (_, c) => new Date(c.savedAt).toLocaleString() },
  {
    key: "export",
    render: (_, c) => (
      <Button size="small" type="link" href={exportUrl(c)} download>
        Export
      </Button>
    ),
  },
];

function exportUrl(build: ProtoBuild): string {
  return `/settings/protos/export?channel=${encodeURIComponent(build.channel)}&buildKey=${encodeURIComponent(build.buildKey)}`;
}

/** Settings → Protos: what decodes the telemetry, extracting again, and exporting the .proto files. */
export function ProtosPanel() {
  const [info, setInfo] = useState<ProtosInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const { notification } = App.useApp();

  const load = async () => {
    const result = await settle(fetchProtos);
    if (result.ok) {
      setInfo(result.value);
      setError(null);
    } else {
      setError(result.error);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  // While extracting, check every second until it's done.
  const extracting = info?.extracting ?? false;
  useEffect(() => {
    if (!extracting) return;
    const timer = setInterval(() => void load(), 1000);
    return () => clearInterval(timer);
  }, [extracting]);

  useNotice(notification, "protos-error", error ? { tone: "error", title: error } : null);
  const done = asked && info && !info.extracting ? info : null;
  useNotice(
    notification,
    "protos-extract",
    done?.lastError
      ? { tone: "error", title: "Not extracted", description: done.lastError, sig: done.lastError }
      : done?.lastExtractedAt
        ? { tone: "success", title: `Extracted again at ${new Date(done.lastExtractedAt).toLocaleTimeString()}.`, duration: 6 }
        : null,
  );

  const reextract = async () => {
    setAsked(true);
    const result = await settle(postReextract);
    if (!result.ok) setError(result.error);
    await load();
  };

  return (
    <Card title="Protos">
      <Flex vertical gap={12}>
        {info && (
          <>
            <Typography.Text>
              <strong>{SOURCES[info.source] ?? info.source}</strong>
              {info.build && <> for {buildName(info.build)}</>}.
            </Typography.Text>
            {info.install ? (
              <>
                <Typography.Text type="secondary">
                  Game: <Typography.Text code>{info.install.exePath}</Typography.Text>
                </Typography.Text>
                {info.mode !== "auto" && (
                  <Typography.Text type="secondary">
                    {info.install.channel} is set to use {MODES[info.mode]} (Telemetry source above).
                  </Typography.Text>
                )}
              </>
            ) : (
              <Typography.Text type="secondary">No Star Citizen install found, so the bundled protos are used.</Typography.Text>
            )}
            <Flex wrap gap={8}>
              <Button onClick={reextract} loading={info.extracting} disabled={!info.install || info.mode === "reflection" || info.mode === "bundled"}>
                {info.extracting ? "Extracting…" : "Re-extract now"}
              </Button>
              <Button href="/settings/protos/export" download>
                Export protos in use
              </Button>
            </Flex>
            <Typography.Text type="secondary">
              Re-extract scans the game's exe again, for when the telemetry looks wrong after a patch. The export is a zip of the .proto files rebuilt from what is in use, plus{" "}
              <Typography.Text code>descriptors.binpb</Typography.Text> for <Typography.Text code>protoc --descriptor_set_in</Typography.Text>. Each cached build below can be exported from its row.
            </Typography.Text>
            {info.cached.length > 0 && (
              <Table<CachedBuild> size="small" rowKey={(c) => `${c.channel}-${c.buildKey}`} columns={COLUMNS} dataSource={info.cached} pagination={false} />
            )}
            <Typography.Text type="secondary">
              Cache: <Typography.Text code>{info.cacheDir}</Typography.Text>
            </Typography.Text>
          </>
        )}
        {!info && !error && <Spin />}
      </Flex>
    </Card>
  );
}
