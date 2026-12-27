import { App, Button, Card, Empty, Flex, List, QRCode, Result, Select, Statistic, Switch, Typography } from "antd";
import { useEffect, useEffectEvent, useState } from "react";
import { Link } from "react-router";
import { CheckRow } from "../setup/CheckRow";
import type { SetupFix } from "../setup/types";
import { useSetupChecks } from "../setup/useSetupChecks";
import { AppShell, Intro } from "../ui/AppShell";
import { useNotice } from "../ui/notices";
import { useDocumentTitle } from "../useDocumentTitle";
import { NewLayoutForm } from "./NewLayoutForm";
import type { DevicesInfo, PairedDevice, PairingCode } from "./types";
import { useDevices } from "./useDevices";

const FIREWALL_CHECK = "firewall";

/** "just now", "5 min ago", "3 h ago", then the date. */
function ago(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return new Date(iso).toLocaleDateString();
}

/** The current time, updated every second. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

interface PairingPanelProps {
  info: DevicesInfo;
  now: number;
  onStart: () => void;
  starting: boolean;
}

function PairingPanel({ info, now, onStart, starting }: PairingPanelProps) {
  const [urlIndex, setUrlIndex] = useState(0);
  const url = info.urls[Math.min(urlIndex, info.urls.length - 1)];
  const code: PairingCode | null = info.pairing && Date.parse(info.pairing.expiresAt) > now ? info.pairing : null;
  const secondsLeft = code ? Math.max(0, Math.round((Date.parse(code.expiresAt) - now) / 1000)) : 0;
  const pairUrl = code && url ? `${url}/pair?code=${code.code}` : null;

  if (!info.lan) {
    return (
      <Card title="Pair a device">
        <Typography.Text type="secondary">
          LAN access is off. Turn on <i>Phones and tablets on this network can connect</i> in{" "}
          <Link to="/settings">Settings</Link> and restart HorizonMFD to use phones and tablets.
        </Typography.Text>
      </Card>
    );
  }

  return (
    <Card title="Pair a device">
      {info.urls.length === 0 ? (
        <Typography.Text type="secondary">
          This PC has no network address other devices can reach. Is it connected to Wi-Fi or Ethernet?
        </Typography.Text>
      ) : (
        <Typography.Text type="secondary">
          On the phone or tablet, scan the code, or open <Typography.Text code>{url}</Typography.Text> and enter the
          code. It works once and expires after 10 minutes.
        </Typography.Text>
      )}
      {pairUrl && code ? (
        <Flex wrap align="center" gap={24} style={{ marginTop: 16 }}>
          {/* Dark on white whatever the theme: scanners read that best. */}
          <QRCode value={pairUrl} size={196} color="#000000" bgColor="#ffffff" title={pairUrl} />
          <Flex vertical gap={8}>
            <Statistic
              title={`Expires in ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`}
              value={code.code}
              groupSeparator=""
              styles={{ content: { fontSize: 40, fontWeight: 700, letterSpacing: "0.15em", fontVariantNumeric: "tabular-nums" } }}
              aria-label={`Pairing code ${code.code.split("").join(" ")}`}
            />
            {info.urls.length > 1 && (
              <Select
                aria-label="Address"
                value={urlIndex}
                onChange={setUrlIndex}
                options={info.urls.map((u, i) => ({ value: i, label: u }))}
                style={{ minWidth: 240 }}
              />
            )}
            <div>
              <Button disabled={starting} onClick={onStart}>
                New code
              </Button>
            </div>
          </Flex>
        </Flex>
      ) : (
        info.urls.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <Button type="primary" disabled={starting} onClick={onStart}>
              Pair a new device
            </Button>
          </div>
        )
      )}
    </Card>
  );
}

/** The device's screen, with *New layout…* for it. */
function ScreenLine({ device }: { device: PairedDevice }) {
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen((o) => !o);
  const screen = device.screen;
  if (!screen) {
    return <Typography.Text type="secondary">Screen not reported yet: open the viewer (/view) on the device.</Typography.Text>;
  }
  return (
    <>
      <Typography.Text type="secondary">
        Screen {screen.width}×{screen.height} · ×{screen.pixelRatio}{" "}
        <Button type="link" onClick={toggle} aria-expanded={open}>
          {open ? "Cancel" : "New layout…"}
        </Button>
      </Typography.Text>
      {open && (
        <NewLayoutForm deviceName={device.name} deviceId={device.id} screen={{ width: screen.width, height: screen.height }} rotatable />
      )}
    </>
  );
}

interface AnyKeyLineProps {
  device: PairedDevice;
  busy: boolean;
  onChange: (anyKey: boolean) => void;
}

/** Whether the device may send any key: the viewer doesn't need it, scripts using the device's token do. */
function AnyKeyLine({ device, busy, onChange }: AnyKeyLineProps) {
  return (
    <Typography.Text type="secondary">
      <label>
        <Switch size="small" checked={device.anyKey} disabled={busy} onChange={onChange} style={{ marginRight: 8 }} />
        May send any key (for scripts)
      </label>
      {device.anyKey ? "" : " · now only what the buttons in your layouts do"}
    </Typography.Text>
  );
}

/** *New layout…* for this PC's screen, for a viewer open in a full-screen browser here. */
function ThisPcPanel() {
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen((o) => !o);
  const screen = { width: window.screen.width, height: window.screen.height };
  return (
    <Card title="This PC">
      <Typography.Text type="secondary">
        Screen {screen.width}×{screen.height}.{" "}
        <Button type="link" onClick={toggle} aria-expanded={open}>
          {open ? "Cancel" : "New layout…"}
        </Button>
      </Typography.Text>
      {open && <NewLayoutForm deviceName="This PC" screen={screen} rotatable={false} />}
    </Card>
  );
}

type Outcome = { ok: boolean; message: string };

export function DevicesPage() {
  useDocumentTitle("HorizonMFD – Devices");
  const { modal, notification } = App.useApp();
  const now = useNow();
  const { info, error, forbidden, startPairing, revoke, allowAnyKey } = useDevices();
  const { report, applyFix } = useSetupChecks(5000);
  const [busy, setBusy] = useState(false);
  /** Device ids known when pairing started, to notice the one that pairs. */
  const [watching, setWatching] = useState<Set<string> | null>(null);

  const firewall = report?.checks.find((c) => c.id === FIREWALL_CHECK);
  const notify = ({ ok, message }: Outcome) => notification.open({ type: ok ? "success" : "error", title: message });

  const onPaired = useEffectEvent((name: string) => notify({ ok: true, message: `Paired: ${name}` }));
  useEffect(() => {
    if (!watching || !info) return;
    const added = info.devices.find((d) => !watching.has(d.id));
    if (added) {
      setWatching(null);
      onPaired(added.name);
    }
  }, [info, watching]);

  const start = async () => {
    setBusy(true);
    setWatching(new Set(info?.devices.map((d) => d.id) ?? []));
    // startPairing doesn't throw: a failure comes back as the message.
    const started = await startPairing();
    if (typeof started === "string") notify({ ok: false, message: started });
    setBusy(false);
  };

  /** Runs a confirmed action. applyFix and revoke don't throw: failures come back as their results. */
  const run = async (action: () => Promise<Outcome>) => {
    setBusy(true);
    notify(await action());
    setBusy(false);
  };

  const revokeDevice = async (device: PairedDevice): Promise<Outcome> => {
    const failed = await revoke(device.id);
    return failed ? { ok: false, message: failed } : { ok: true, message: `Revoked ${device.name}.` };
  };

  const setAnyKey = async (device: PairedDevice, anyKey: boolean) => {
    setBusy(true);
    const failed = await allowAnyKey(device.id, anyKey);
    if (failed) notify({ ok: false, message: failed });
    setBusy(false);
  };

  const askFix = (fix: SetupFix) => {
    modal.confirm({
      title: fix.label,
      content: fix.confirm,
      okText: fix.label,
      onOk: () => void run(() => applyFix(fix.id)),
    });
  };

  const askRevoke = (device: PairedDevice) => {
    modal.confirm({
      title: `Revoke ${device.name}?`,
      content: "It loses access straight away and has to pair again to come back.",
      okText: "Revoke",
      okButtonProps: { danger: true },
      onOk: () => void run(() => revokeDevice(device)),
    });
  };

  useNotice(notification, "devices-unreachable", error && !forbidden ? { tone: "warning", title: `Can't reach HorizonMFD (${error}). Is it running?` } : null);

  if (forbidden) {
    return (
      <AppShell title="Devices">
        <Result status="warning" title="Pairing and the device list are only available on the gaming PC." subTitle="Open this page there." />
      </AppShell>
    );
  }

  return (
    <AppShell title="Devices">
      <Intro>
        Phones, tablets and other PCs on your network can use HorizonMFD once they are paired. Unpaired devices
        only see the pairing page.
      </Intro>

      <Flex vertical gap={16}>
        {info && (
          <>
            {info.lan && info.urls.length > 0 && (
              <Card title="Network address">
                <Flex vertical gap={4}>
                  {info.urls.map((u) => (
                    <Typography.Text key={u} code copyable style={{ fontSize: 15 }}>
                      {u}
                    </Typography.Text>
                  ))}
                </Flex>
                {firewall && firewall.status !== "skipped" && (
                  <div style={{ marginTop: 12 }}>
                    <CheckRow check={firewall} highlight={firewall.status === "failed"} busy={busy} onFix={askFix} />
                  </div>
                )}
              </Card>
            )}

            <PairingPanel info={info} now={now} onStart={start} starting={busy} />

            <Card title="Paired devices">
              {info.devices.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="None yet." />
              ) : (
                <List
                  dataSource={info.devices}
                  rowKey="id"
                  renderItem={(d) => (
                    <List.Item
                      actions={[
                        <Button key="revoke" danger onClick={() => askRevoke(d)}>
                          Revoke
                        </Button>,
                      ]}
                    >
                      <List.Item.Meta
                        title={<span style={{ overflowWrap: "anywhere" }}>{d.name}</span>}
                        description={
                          <Flex vertical gap={2}>
                            <span>
                              Paired {new Date(d.pairedAt).toLocaleDateString()} · last seen {ago(d.lastSeen, now)}
                            </span>
                            <ScreenLine device={d} />
                            <AnyKeyLine device={d} busy={busy} onChange={(anyKey) => void setAnyKey(d, anyKey)} />
                          </Flex>
                        }
                      />
                    </List.Item>
                  )}
                />
              )}
            </Card>

            <ThisPcPanel />
          </>
        )}
      </Flex>
    </AppShell>
  );
}
