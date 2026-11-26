import styled from "@emotion/styled";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { Banner, Bar, Intro, Main, Muted, Notice, Panel } from "../components/Page";
import { CheckField, Hint, NumberField, Row, SelectField, TextField, type Option } from "../editor/controls";
import { useDocumentTitle } from "../useDocumentTitle";
import { addressAfterRestart, useSettings, waitForApp, type SettingName, type SettingsValues } from "./useSettings";

const Fields = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 560px;
`;

const FieldError = styled.p`
  margin: 0;
  color: #ff9492;
  font-size: 12px;
`;

const Actions = styled.div`
  position: sticky;
  bottom: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
  background: #0b0e12;
`;

const Button = styled.button`
  padding: 6px 16px;
  border: 1px solid #3a434f;
  border-radius: 6px;
  background: #21262d;
  color: #e6edf3;
  font: inherit;
  cursor: pointer;

  &[data-primary="true"] {
    border-color: #2f6f3e;
    background: #1d3a26;
  }
  &:hover:not(:disabled) {
    border-color: #6e7681;
  }
  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
`;

const LABELS: Record<SettingName, string> = {
  grpcAddress: "Game telemetry address",
  channel: "Channel",
  gameDir: "Game folder",
  httpHost: "LAN access",
  httpPort: "Port",
  bringGameToFront: "Bring the game to the front",
  checkForUpdates: "Check for updates",
  sendWhenNotFocused: "Send key presses when the game isn't the active window",
};

const KNOWN_CHANNELS = ["auto", "LIVE", "PTU", "EPTU", "TECH-PREVIEW"];

const GRPC_MODES: Option<"auto" | "custom">[] = [
  { value: "auto", label: "Automatic (from the channel's user.cfg)" },
  { value: "custom", label: "This address:" },
];

const LAN_HOST = "0.0.0.0";
const LOCAL_HOST = "127.0.0.1";

const same = (a: SettingsValues, b: SettingsValues) => JSON.stringify(a) === JSON.stringify(b);

type Restart = { kind: "idle" } | { kind: "waiting"; address: string } | { kind: "failed"; message: string };

/** The app's settings (docs/PLAN.md 2.1), saved to settings.json on this PC. */
export function SettingsPage() {
  useDocumentTitle("SC Data Tunnel – Settings");
  const { info, error, forbidden, save, restart } = useSettings();
  const [draft, setDraft] = useState<SettingsValues | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<SettingName, string>>>({});
  const [warnings, setWarnings] = useState<string[]>([]);
  const [restartState, setRestartState] = useState<Restart>({ kind: "idle" });
  const leaving = useRef(false);

  // The form starts from the file, once; later loads (after saving) don't overwrite what is typed.
  useEffect(() => {
    if (info && !draft) setDraft(info.file);
  }, [info, draft]);
  useEffect(
    () => () => {
      leaving.current = true;
    },
    [],
  );

  const set = useCallback(<K extends SettingName>(name: K, value: SettingsValues[K]) => setDraft((d) => (d ? { ...d, [name]: value } : d)), []);
  const onChannel = useCallback((v: string) => set("channel", v), [set]);
  const onGameDir = useCallback((v: string | undefined) => set("gameDir", v ?? null), [set]);
  const onGrpcMode = useCallback((v: "auto" | "custom") => set("grpcAddress", v === "auto" ? "auto" : "127.0.0.1:2942"), [set]);
  const onGrpc = useCallback((v: string | undefined) => set("grpcAddress", v ?? ""), [set]);
  const onLan = useCallback((on: boolean) => set("httpHost", on ? LAN_HOST : LOCAL_HOST), [set]);
  const onHost = useCallback((v: string | undefined) => set("httpHost", v ?? ""), [set]);
  const onPort = useCallback((v: number | undefined) => set("httpPort", v ?? 0), [set]);
  const onFront = useCallback((v: boolean) => set("bringGameToFront", v), [set]);
  const onUpdates = useCallback((v: boolean) => set("checkForUpdates", v), [set]);
  const onUnfocused = useCallback((v: boolean) => set("sendWhenNotFocused", v), [set]);

  const dirty = info && draft ? !same(info.file, draft) : false;
  const reset = useCallback(() => {
    if (info) setDraft(info.file);
    setFieldErrors({});
    setSaveError(null);
  }, [info]);

  const submit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!draft) return;
      setSaving(true);
      const result = await save(draft);
      setSaving(false);
      if (result.ok) {
        setFieldErrors({});
        setSaveError(null);
        setWarnings(result.warnings);
      } else {
        setFieldErrors(result.errors ?? {});
        setSaveError(result.error);
      }
    },
    [draft, save],
  );

  const restartNow = useCallback(async () => {
    if (!info) return;
    const address = addressAfterRestart(info.next, window.location);
    const origin = new URL(address).origin;
    const failed = await restart();
    if (failed) {
      setRestartState({ kind: "failed", message: failed });
      return;
    }
    setRestartState({ kind: "waiting", address });
    const up = await waitForApp(origin, origin === window.location.origin, 60_000, () => leaving.current);
    if (leaving.current) return;
    if (up) window.location.href = address;
    else setRestartState({ kind: "failed", message: `sc-data-tunnel didn't come back at ${origin} within a minute. Check the tray, or the log folder.` });
  }, [info, restart]);

  const channels = useMemo<Option<string>[]>(() => {
    const list = draft && !KNOWN_CHANNELS.includes(draft.channel) ? [...KNOWN_CHANNELS, draft.channel] : KNOWN_CHANNELS;
    return list.map((c) => ({ value: c, label: c === "auto" ? "Automatic (the running game's, else LIVE)" : c }));
  }, [draft]);

  if (forbidden) {
    return (
      <>
        <Bar>
          <h1>Settings</h1>
        </Bar>
        <Main>
          <Notice>Settings can only be changed on the gaming PC. Open this page there, from the tray icon's menu.</Notice>
        </Main>
      </>
    );
  }

  const env = info?.envOverrides ?? {};
  const fromEnv = (name: SettingName) => (env[name] ? <Hint>Set by the environment variable {env[name]}; the file's value is used without it.</Hint> : null);
  const fieldError = (name: SettingName) => (fieldErrors[name] ? <FieldError role="alert">{fieldErrors[name]}</FieldError> : null);
  const pending = info?.restartPending ?? [];
  const grpcAuto = draft?.grpcAddress.toLowerCase() === "auto";
  const hostIsSimple = draft ? draft.httpHost === LAN_HOST || draft.httpHost === LOCAL_HOST : true;

  return (
    <>
      <Bar>
        <h1>Settings</h1>
        <nav>
          <Link to="/edit">Editor</Link>
          <Link to="/devices">Devices</Link>
          <Link to="/setup">Setup</Link>
        </nav>
      </Bar>
      <Main>
        <Intro>
          Saved to <code>{info?.path ?? "settings.json"}</code> on this PC. Comments written into that file by hand aren't kept.
        </Intro>
        {error && <Banner ok={false}><span>Could not load the settings: {error}</span></Banner>}

        {pending.length > 0 && restartState.kind === "idle" && (
          <Banner ok>
            <span>
              Saved. {pending.map((p) => LABELS[p]).join(", ")} {pending.length === 1 ? "applies" : "apply"} after a restart.
              {!info?.canRestart && " Restart sc-data-tunnel from its tray icon's menu."}
            </span>
            {info?.canRestart && (
              <Button type="button" data-primary onClick={restartNow}>
                Restart now
              </Button>
            )}
          </Banner>
        )}
        {restartState.kind === "waiting" && <Notice role="status">Restarting… this page reloads at {restartState.address} once sc-data-tunnel is back.</Notice>}
        {restartState.kind === "failed" && <Banner ok={false}><span>{restartState.message}</span></Banner>}
        {warnings.map((w) => (
          <Notice key={w}>{w}</Notice>
        ))}

        {draft && (
          <form onSubmit={submit}>
            <Panel>
              <h2>Game</h2>
              <Fields>
                <Row label={LABELS.channel}>{(id) => <SelectField id={id} value={draft.channel} options={channels} onChange={onChannel} />}</Row>
                {fromEnv("channel")}
                {fieldError("channel")}
                <Row label={LABELS.gameDir}>{(id) => <TextField id={id} value={draft.gameDir ?? undefined} onChange={onGameDir} placeholder="found automatically" maxLength={400} />}</Row>
                <Hint>The StarCitizen folder holding LIVE, PTU and so on. Leave empty unless setup can't find the game.</Hint>
                {fromEnv("gameDir")}
                {fieldError("gameDir")}
                <Row label={LABELS.grpcAddress}>
                  {(id) => (
                    <SelectField
                      id={id}
                      value={grpcAuto ? "auto" : "custom"}
                      options={GRPC_MODES}
                      onChange={onGrpcMode}
                    />
                  )}
                </Row>
                {!grpcAuto && <Row label="">{(id) => <TextField id={id} value={draft.grpcAddress} onChange={onGrpc} placeholder="127.0.0.1:2942" maxLength={200} invalid={!!fieldErrors.grpcAddress} />}</Row>}
                {fromEnv("grpcAddress")}
                {fieldError("grpcAddress")}
              </Fields>
            </Panel>

            <Panel>
              <h2>Network</h2>
              <Fields>
                {hostIsSimple ? (
                  <CheckField checked={draft.httpHost === LAN_HOST} onChange={onLan} label="Phones and tablets on this network can connect (after pairing)" />
                ) : (
                  <Row label="Listen on">{(id) => <TextField id={id} value={draft.httpHost} onChange={onHost} maxLength={64} invalid={!!fieldErrors.httpHost} />}</Row>
                )}
                {fromEnv("httpHost")}
                {fieldError("httpHost")}
                <Row label={LABELS.httpPort}>{(id) => <NumberField id={id} value={draft.httpPort} onChange={onPort} min={1} max={65535} integer />}</Row>
                <Hint>Paired devices use this address too: after changing the port, open the new address on them.</Hint>
                {fromEnv("httpPort")}
                {fieldError("httpPort")}
              </Fields>
            </Panel>

            <Panel>
              <h2>Buttons</h2>
              <Fields>
                <CheckField checked={draft.bringGameToFront} onChange={onFront} label="Bring Star Citizen to the front when a button is pressed while another window has focus" />
                <Hint>Off: such presses are dropped and the viewer says why. Windows often refuses to switch windows anyway. Applies at once.</Hint>
                <CheckField checked={draft.sendWhenNotFocused} onChange={onUnfocused} label="Send key presses even when Star Citizen isn't the active window" />
                <Hint>
                  Presses then go to whichever window is in front, so keys can land in another app, such as a chat window or the browser. The game must still be running. Applies at once.
                  {draft.sendWhenNotFocused && draft.bringGameToFront && " The game isn't brought to the front while this is on."}
                </Hint>
              </Fields>
            </Panel>

            <Panel>
              <h2>Updates</h2>
              <Fields>
                <CheckField checked={draft.checkForUpdates} onChange={onUpdates} label="Check GitHub for new versions (installed copies only)" />
                {fromEnv("checkForUpdates")}
              </Fields>
            </Panel>

            <Actions>
              <Button type="submit" data-primary disabled={!dirty || saving}>
                {saving ? "Saving…" : "Save"}
              </Button>
              <Button type="button" onClick={reset} disabled={!dirty || saving}>
                Undo changes
              </Button>
              {saveError && <FieldError role="alert">{saveError}</FieldError>}
              {!dirty && !saveError && <Muted>No unsaved changes.</Muted>}
            </Actions>
          </form>
        )}
        {!draft && !error && <Muted>Loading…</Muted>}
      </Main>
    </>
  );
}

