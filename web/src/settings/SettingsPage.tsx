import styled from "@emotion/styled";
import { App, Button, Card, Checkbox, Flex, Form, Input, InputNumber, Result, Select, Spin, Typography } from "antd";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { AppShell, Intro } from "../ui/AppShell";
import { useNotice } from "../ui/notices";
import { useDocumentTitle } from "../useDocumentTitle";
import { BackupsPanel } from "./BackupsPanel";
import { ProtosPanel } from "./ProtosPanel";
import { UpdatesCard } from "./UpdatesCard";
import { useUpdates } from "./useUpdates";
import { addressAfterRestart, SETTING_LABELS, useSettings, waitForApp, type ProtoSourceMode, type SettingName, type SettingsValues } from "./useSettings";

const Actions = styled.div`
  position: sticky;
  bottom: 0;
  z-index: 1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
  background: var(--ant-color-bg-layout);
`;

const Fields = styled(Form)`
  max-width: 560px;
`;

/** One row per channel: its name, then its source. */
const SourceGrid = styled.div`
  display: grid;
  grid-template-columns: max-content 1fr;
  align-items: center;
  gap: 8px 12px;
`;

const KNOWN_CHANNELS = ["auto", "LIVE", "PTU", "EPTU", "TECH-PREVIEW"];

const PROTO_SOURCES: { value: ProtoSourceMode; label: string }[] = [
  { value: "auto", label: "Automatic (running game, else game exe, else bundled)" },
  { value: "reflection", label: "Running game only" },
  { value: "exe", label: "Game exe only" },
  { value: "bundled", label: "Bundled with HorizonMFD (may be older than the game)" },
];

/** Sets one channel's source; automatic is the default, so it is left out. Keys stay sorted, so equal maps compare equal. */
function withProtoSource(sources: Record<string, ProtoSourceMode>, channel: string, mode: ProtoSourceMode): Record<string, ProtoSourceMode> {
  // The server compares channel names case-insensitively.
  const others = Object.entries(sources).filter(([c]) => c.toLowerCase() !== channel.toLowerCase());
  const next = mode === "auto" ? others : [...others, [channel, mode] as const];
  return Object.fromEntries(next.sort(([a], [b]) => a.localeCompare(b)));
}

function protoSourceOf(sources: Record<string, ProtoSourceMode>, channel: string): ProtoSourceMode {
  return Object.entries(sources).find(([c]) => c.toLowerCase() === channel.toLowerCase())?.[1] ?? "auto";
}

const GRPC_MODES = [
  { value: "auto", label: "Automatic (from the channel's user.cfg)" },
  { value: "custom", label: "This address:" },
];

const LAN_HOST = "0.0.0.0";
const LOCAL_HOST = "127.0.0.1";

const same = (a: SettingsValues, b: SettingsValues) => JSON.stringify(a) === JSON.stringify(b);

type Restart = { kind: "idle" } | { kind: "waiting"; address: string } | { kind: "failed"; message: string };

/** The app's settings, saved to settings.json on this PC. */
export function SettingsPage() {
  useDocumentTitle("HorizonMFD – Settings");
  const { info, error, forbidden, load, save, restart } = useSettings();
  const updates = useUpdates();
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

  const set = <K extends SettingName>(name: K, value: SettingsValues[K]) => setDraft((d) => (d ? { ...d, [name]: value } : d));
  const text = (value: string) => (value === "" ? undefined : value);

  const dirty = info && draft ? !same(info.file, draft) : false;
  const reset = () => {
    if (info) setDraft(info.file);
    setFieldErrors({});
    setSaveError(null);
  };

  // A restored backup replaced settings.json: the form starts over from it.
  const onRestored = async () => {
    const next = await load();
    if (next) setDraft(next.file);
    void updates.load();
    setFieldErrors({});
    setSaveError(null);
  };

  const submit = async () => {
    if (!draft) return;
    setSaving(true);
    const result = await save(draft);
    setSaving(false);
    if (result.ok) {
      setFieldErrors({});
      setSaveError(null);
      setWarnings(result.warnings);
      // Another choice of version applies at once.
      void updates.load();
    } else {
      setFieldErrors(result.errors ?? {});
      setSaveError(result.error);
    }
  };

  /** Runs `start`, which makes the app quit and start again, and reloads this page once it's back. */
  const restartWith = async (start: () => Promise<string | null>, minutes: number) => {
    if (!info) return;
    const address = addressAfterRestart(info.next, window.location);
    const origin = new URL(address).origin;
    const failed = await start();
    if (failed) {
      setRestartState({ kind: "failed", message: failed });
      return;
    }
    setRestartState({ kind: "waiting", address });
    const up = await waitForApp(origin, origin === window.location.origin, minutes * 60_000, () => leaving.current);
    if (leaving.current) return;
    if (up) window.location.href = address;
    else setRestartState({ kind: "failed", message: `HorizonMFD didn't come back at ${origin} within ${minutes === 1 ? "a minute" : `${minutes} minutes`}. Check the tray, or the log folder.` });
  };

  const restartNow = () => restartWith(restart, 1);
  // Replacing the app's files takes longer than a restart.
  const installNow = () => restartWith(updates.install, 3);

  const channelList = draft && !KNOWN_CHANNELS.includes(draft.channel) ? [...KNOWN_CHANNELS, draft.channel] : KNOWN_CHANNELS;
  const channels = channelList.map((c) => ({ value: c, label: c === "auto" ? "Automatic (the running game's, else LIVE)" : c }));
  // The known channels, and any other the file names.
  const knownSourceChannels = KNOWN_CHANNELS.filter((c) => c !== "auto");
  const sourceChannels = [
    ...knownSourceChannels,
    ...Object.keys(draft?.protoSources ?? {}).filter((c) => !knownSourceChannels.some((k) => k.toLowerCase() === c.toLowerCase())),
  ];

  const { notification } = App.useApp();
  const pending = info?.restartPending ?? [];
  useNotice(notification, "settings-load", error ? { tone: "error", title: `Could not load the settings: ${error}` } : null);
  useNotice(
    notification,
    "settings-restart",
    restartState.kind === "waiting"
      ? { tone: "info", title: "Restarting…", description: `This page reloads at ${restartState.address} once HorizonMFD is back.` }
      : restartState.kind === "failed"
        ? { tone: "error", title: "Not restarted", description: restartState.message }
        : pending.length > 0
          ? {
              tone: "success",
              title: "Saved",
              description: `${pending.map((p) => SETTING_LABELS[p]).join(", ")} ${pending.length === 1 ? "applies" : "apply"} after a restart.${info?.canRestart ? "" : " Restart HorizonMFD from its tray icon's menu."}`,
              actions: info?.canRestart && (
                <Button type="primary" onClick={restartNow}>
                  Restart now
                </Button>
              ),
              sig: `restart|${pending.join(",")}|${info?.canRestart}`,
            }
          : null,
  );
  useNotice(
    notification,
    "settings-warnings",
    warnings.length > 0
      ? {
          tone: "warning",
          title: warnings.length === 1 ? warnings[0] : `${warnings.length} warnings`,
          description:
            warnings.length > 1 ? (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            ) : undefined,
          sig: warnings.join("|"),
        }
      : null,
  );

  if (forbidden) {
    return (
      <AppShell title="Settings">
        <Result status="warning" title="Settings can only be changed on the gaming PC." subTitle="Open this page there, from the tray icon's menu." />
      </AppShell>
    );
  }

  const env = info?.envOverrides ?? {};
  /** A field's help line: the error the server gave, else the hints (and the environment variable that overrides it). */
  const item = (name: SettingName | null, hint?: ReactNode) => {
    const err = name ? fieldErrors[name] : undefined;
    const envHint = name && env[name] ? `Set by the environment variable ${env[name]}; the file's value is used without it.` : null;
    return {
      validateStatus: err ? ("error" as const) : undefined,
      help: err,
      extra:
        hint || envHint ? (
          <>
            {hint}
            {hint && envHint && " "}
            {envHint}
          </>
        ) : undefined,
    };
  };
  const grpcAuto = draft?.grpcAddress.toLowerCase() === "auto";
  const hostIsSimple = draft ? draft.httpHost === LAN_HOST || draft.httpHost === LOCAL_HOST : true;

  return (
    <AppShell title="Settings">
      <Intro>
        Saved to <Typography.Text code>{info?.path ?? "settings.json"}</Typography.Text> on this PC. Comments written into that file by hand aren't kept.
      </Intro>

      {draft && (
        <Fields layout="vertical" onFinish={submit}>
          <Flex vertical gap={16}>
            <Card title="Game">
              <Form.Item label={SETTING_LABELS.channel} {...item("channel")}>
                <Select value={draft.channel} options={channels} onChange={(v: string) => set("channel", v)} />
              </Form.Item>
              <Form.Item
                label={SETTING_LABELS.gameDir}
                {...item("gameDir", "The StarCitizen folder holding LIVE, PTU and so on. Leave empty unless setup can't find the game.")}
              >
                <Input
                  value={draft.gameDir ?? ""}
                  onChange={(e) => set("gameDir", text(e.target.value) ?? null)}
                  placeholder="found automatically"
                  maxLength={400}
                />
              </Form.Item>
              <Form.Item label={SETTING_LABELS.grpcAddress} {...item("grpcAddress")} style={{ marginBottom: 0 }}>
                <Flex vertical gap={8}>
                  <Select
                    value={grpcAuto ? "auto" : "custom"}
                    options={GRPC_MODES}
                    onChange={(v: string) => set("grpcAddress", v === "auto" ? "auto" : "127.0.0.1:2942")}
                  />
                  {!grpcAuto && (
                    <Input
                      aria-label="Telemetry address"
                      value={draft.grpcAddress}
                      onChange={(e) => set("grpcAddress", e.target.value)}
                      placeholder="127.0.0.1:2942"
                      maxLength={200}
                      status={fieldErrors.grpcAddress ? "error" : undefined}
                    />
                  )}
                </Flex>
              </Form.Item>
            </Card>

            <Card title={SETTING_LABELS.protoSources}>
              <Form.Item
                style={{ marginBottom: 0 }}
                {...item(
                  "protoSources",
                  "Which protos decode each game environment's telemetry. Automatic picks the best one available; the others use only that source, with the bundled protos as the fallback. Applies after a restart.",
                )}
              >
                <SourceGrid>
                  {sourceChannels.map((channel) => (
                    <Fragment key={channel}>
                      <Typography.Text id={`proto-source-${channel}`}>{channel}</Typography.Text>
                      <Select
                        aria-labelledby={`proto-source-${channel}`}
                        value={protoSourceOf(draft.protoSources, channel)}
                        options={PROTO_SOURCES}
                        onChange={(v: ProtoSourceMode) => set("protoSources", withProtoSource(draft.protoSources, channel, v))}
                      />
                    </Fragment>
                  ))}
                </SourceGrid>
              </Form.Item>
            </Card>

            <Card title="Network">
              {hostIsSimple ? (
                <Form.Item {...item("httpHost")}>
                  <Checkbox checked={draft.httpHost === LAN_HOST} onChange={(e) => set("httpHost", e.target.checked ? LAN_HOST : LOCAL_HOST)}>
                    Phones and tablets on this network can connect (after pairing)
                  </Checkbox>
                </Form.Item>
              ) : (
                <Form.Item label="Listen on" {...item("httpHost")}>
                  <Input value={draft.httpHost} onChange={(e) => set("httpHost", e.target.value)} maxLength={64} />
                </Form.Item>
              )}
              <Form.Item
                label={SETTING_LABELS.httpPort}
                style={{ marginBottom: 0 }}
                {...item("httpPort", "Paired devices use this address too: after changing the port, open the new address on them.")}
              >
                <InputNumber value={draft.httpPort} onChange={(v) => set("httpPort", v ?? 0)} min={1} max={65535} precision={0} />
              </Form.Item>
            </Card>

            <Card title="Buttons">
              <Form.Item
                {...item(null, "Off: such presses are dropped and the viewer says why. Windows often refuses to switch windows anyway. Applies at once.")}
              >
                <Checkbox checked={draft.bringGameToFront} onChange={(e) => set("bringGameToFront", e.target.checked)}>
                  Bring Star Citizen to the front when a button is pressed while another window has focus
                </Checkbox>
              </Form.Item>
              <Form.Item
                {...item(
                  null,
                  <>
                    Power, sleep, the Windows keys and Ctrl+Esc act on this PC, not the game. Any paired device can ask for them, so only turn this off if a button needs one.
                    Applies at once.
                  </>,
                )}
              >
                <Checkbox checked={draft.blockSystemKeys} onChange={(e) => set("blockSystemKeys", e.target.checked)}>
                  {SETTING_LABELS.blockSystemKeys}
                </Checkbox>
              </Form.Item>
              <Form.Item
                style={{ marginBottom: 0 }}
                {...item(
                  null,
                  <>
                    Presses then go to whichever window is in front, so keys can land in another app, such as a chat window or the browser. That includes any key a paired device asks for, not just your layouts' buttons.
                    The game must still be running.
                    Applies at once.
                    {draft.sendWhenNotFocused && draft.bringGameToFront && " The game isn't brought to the front while this is on."}
                  </>,
                )}
              >
                <Checkbox checked={draft.sendWhenNotFocused} onChange={(e) => set("sendWhenNotFocused", e.target.checked)}>
                  Send key presses even when Star Citizen isn't the active window
                </Checkbox>
              </Form.Item>
            </Card>

            <Card title="Startup">
              <Form.Item style={{ marginBottom: 0 }} {...item("notifyOnStart")}>
                <Checkbox checked={draft.notifyOnStart} onChange={(e) => set("notifyOnStart", e.target.checked)}>
                  Show a notification when HorizonMFD starts (not when it starts with Windows)
                </Checkbox>
              </Form.Item>
            </Card>

            <UpdatesCard
              state={updates.state}
              error={updates.error}
              onCheck={updates.check}
              onInstall={installNow}
              installing={restartState.kind === "waiting"}
              checkForUpdates={draft.checkForUpdates}
              onCheckForUpdates={(v) => set("checkForUpdates", v)}
              checkItem={item("checkForUpdates")}
              channel={draft.updateChannel}
              savedChannel={info?.file.updateChannel ?? draft.updateChannel}
              onChannel={(v) => set("updateChannel", v)}
              channelError={fieldErrors.updateChannel}
            />
          </Flex>

          <Actions>
            <Button type="primary" htmlType="submit" loading={saving} disabled={!dirty}>
              {saving ? "Saving…" : "Save"}
            </Button>
            <Button onClick={reset} disabled={!dirty || saving}>
              Undo changes
            </Button>
            {saveError && (
              <Typography.Text type="danger" role="alert">
                {saveError}
              </Typography.Text>
            )}
            {!dirty && !saveError && <Typography.Text type="secondary">No unsaved changes.</Typography.Text>}
          </Actions>
        </Fields>
      )}
      {!draft && !error && <Spin />}
      {info && (
        <Flex vertical gap={16} style={{ marginTop: 16 }}>
          <ProtosPanel />
          <BackupsPanel onRestored={onRestored} />
        </Flex>
      )}
    </AppShell>
  );
}
