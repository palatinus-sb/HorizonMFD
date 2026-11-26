import { useEffect, useState } from "react";
import { GUARD_HEADER, settle } from "../api";
import { Banner, Muted, Panel } from "../components/Page";
import { Hint } from "../editor/controls";
import { Button, ButtonLink, ButtonRow, Fields, List } from "./parts";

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
  bundled: "Bundled with sc-data-tunnel (may be older than the game)",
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

/** Settings → Protos: what decodes the telemetry, extracting again, and exporting the .proto files. */
export function ProtosPanel() {
  const [info, setInfo] = useState<ProtosInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);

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

  const reextract = async () => {
    setAsked(true);
    const result = await settle(postReextract);
    if (!result.ok) setError(result.error);
    await load();
  };

  return (
    <Panel>
      <h2>Protos</h2>
      <Fields>
        {error && (
          <Banner ok={false} role="alert">
            <span>{error}</span>
          </Banner>
        )}
        {info && (
          <>
            <p>
              <strong>{SOURCES[info.source] ?? info.source}</strong>
              {info.build && <> for {buildName(info.build)}</>}.
            </p>
            {info.install ? (
              <Hint>
                Game: <code>{info.install.exePath}</code>
              </Hint>
            ) : (
              <Hint>No Star Citizen install found, so the bundled protos are used.</Hint>
            )}
            {asked && !info.extracting && info.lastError && (
              <Banner ok={false} role="alert">
                <span>{info.lastError}</span>
              </Banner>
            )}
            {asked && !info.extracting && !info.lastError && info.lastExtractedAt && (
              <Banner ok role="status">
                <span>Extracted again at {new Date(info.lastExtractedAt).toLocaleTimeString()}.</span>
              </Banner>
            )}
            <ButtonRow>
              <Button type="button" onClick={reextract} disabled={info.extracting || !info.install}>
                {info.extracting ? "Extracting…" : "Re-extract now"}
              </Button>
              <ButtonLink href="/settings/protos/export" download>
                Export .proto files
              </ButtonLink>
            </ButtonRow>
            <Hint>
              Re-extract scans the game's exe again, for when the telemetry looks wrong after a patch. The export is a zip of the .proto files rebuilt from what is in use,
              plus <code>descriptors.binpb</code> for <code>protoc --descriptor_set_in</code>.
            </Hint>
            {info.cached.length > 0 && (
              <List>
                <thead>
                  <tr>
                    <th>Cached build</th>
                    <th>From</th>
                    <th>Saved</th>
                  </tr>
                </thead>
                <tbody>
                  {info.cached.map((c) => (
                    <tr key={`${c.channel}-${c.buildKey}`}>
                      <td>{buildName(c)}</td>
                      <td>{ORIGINS[c.origin] ?? c.origin}</td>
                      <td>{new Date(c.savedAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </List>
            )}
            <Muted>
              Cache: <code>{info.cacheDir}</code>
            </Muted>
          </>
        )}
        {!info && !error && <Muted>Loading…</Muted>}
      </Fields>
    </Panel>
  );
}
