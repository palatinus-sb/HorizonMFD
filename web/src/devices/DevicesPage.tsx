import styled from "@emotion/styled";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react";
import { Link } from "react-router";
import { Banner, Bar, Intro, Main, Muted, Notice, Panel } from "../components/Page";
import { ActionButton, CheckRow } from "../setup/CheckRow";
import { ConfirmDialog } from "../setup/ConfirmDialog";
import type { SetupFix } from "../setup/types";
import { useSetupChecks } from "../setup/useSetupChecks";
import { useDocumentTitle } from "../useDocumentTitle";
import { NewLayoutForm } from "./NewLayoutForm";
import type { DevicesInfo, PairedDevice, PairingCode } from "./types";
import { useDevices } from "./useDevices";

const FIREWALL_CHECK = "firewall";

const Urls = styled.ul`
  margin: 0 0 12px;
  padding: 0;
  list-style: none;

  & code {
    font-size: 15px;
    color: #e6edf3;
  }
`;

const Checks = styled.ul`
  margin: 0;
  padding: 0;
  list-style: none;
`;

const Pairing = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 24px;
  margin-top: 12px;
`;

const QrFrame = styled.div`
  padding: 12px;
  border-radius: 8px;
  background: #ffffff;
  line-height: 0;
`;

const CodeBox = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;

  & > strong {
    font-size: 40px;
    font-weight: 700;
    letter-spacing: 0.15em;
    font-variant-numeric: tabular-nums;
    color: #e6edf3;
  }
  & select {
    padding: 4px 6px;
    border: 1px solid #3a434f;
    border-radius: 6px;
    background: #21262d;
    color: inherit;
    font: inherit;
  }
`;

const DeviceList = styled.ul`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
`;

const DeviceRow = styled.li`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid #2a313b;
  border-radius: 6px;
  background: #0f1216;

  & > div {
    flex: 1;
    min-width: 0;
  }
  & strong {
    display: block;
    overflow-wrap: anywhere;
  }
  & span {
    color: #9aa5b1;
    font-size: 13px;
  }
`;

const ScreenText = styled.p`
  margin: 6px 0 0;
  font-size: 13px;
  color: #9aa5b1;
`;

const LinkButton = styled.button`
  padding: 0;
  border: none;
  background: none;
  color: #58a6ff;
  font: inherit;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
`;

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
  const chooseUrl = useCallback((e: ChangeEvent<HTMLSelectElement>) => setUrlIndex(Number(e.target.value)), []);

  if (!info.lan) {
    return (
      <Panel>
        <h2>Pair a device</h2>
        <Muted>
          LAN access is off. Turn on <i>Phones and tablets on this network can connect</i> in{" "}
          <Link to="/settings">Settings</Link> and restart sc-data-tunnel to use phones and tablets.
        </Muted>
      </Panel>
    );
  }

  return (
    <Panel>
      <h2>Pair a device</h2>
      {info.urls.length === 0 ? (
        <Muted>This PC has no network address other devices can reach. Is it connected to Wi-Fi or Ethernet?</Muted>
      ) : (
        <Muted>
          On the phone or tablet, scan the code, or open <code>{url}</code> and enter the code. It works once and
          expires after 10 minutes.
        </Muted>
      )}
      {pairUrl && code ? (
        <Pairing>
          <QrFrame>
            <QRCodeSVG value={pairUrl} size={180} marginSize={0} title={pairUrl} />
          </QrFrame>
          <CodeBox>
            <strong aria-label={`Pairing code ${code.code.split("").join(" ")}`}>{code.code}</strong>
            <span>
              Expires in {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
            </span>
            {info.urls.length > 1 && (
              <label>
                Address:{" "}
                <select value={urlIndex} onChange={chooseUrl}>
                  {info.urls.map((u, i) => (
                    <option key={u} value={i}>
                      {u}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <ActionButton type="button" disabled={starting} onClick={onStart}>
              New code
            </ActionButton>
          </CodeBox>
        </Pairing>
      ) : (
        info.urls.length > 0 && (
          <Pairing>
            <ActionButton type="button" disabled={starting} onClick={onStart}>
              Pair a new device
            </ActionButton>
          </Pairing>
        )
      )}
    </Panel>
  );
}

interface DeviceItemProps {
  device: PairedDevice;
  now: number;
  onRevoke: (device: PairedDevice) => void;
}

/** The device's screen, with *New layout…* for it. */
function ScreenLine({ device }: { device: PairedDevice }) {
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((o) => !o), []);
  const screen = device.screen;
  const size = useMemo(() => (screen ? { width: screen.width, height: screen.height } : null), [screen]);
  if (!screen || !size) {
    return <ScreenText>Screen not reported yet: open the viewer (/view) on the device.</ScreenText>;
  }
  return (
    <>
      <ScreenText>
        Screen {screen.width}×{screen.height} · ×{screen.pixelRatio}{" "}
        <LinkButton type="button" onClick={toggle} aria-expanded={open}>
          {open ? "Cancel" : "New layout…"}
        </LinkButton>
      </ScreenText>
      {open && <NewLayoutForm deviceName={device.name} deviceId={device.id} screen={size} rotatable />}
    </>
  );
}

function DeviceItem({ device, now, onRevoke }: DeviceItemProps) {
  const revoke = useCallback(() => onRevoke(device), [device, onRevoke]);
  return (
    <DeviceRow>
      <div>
        <strong>{device.name}</strong>
        <span>
          Paired {new Date(device.pairedAt).toLocaleDateString()} · last seen {ago(device.lastSeen, now)}
        </span>
        <ScreenLine device={device} />
      </div>
      <ActionButton type="button" danger onClick={revoke}>
        Revoke
      </ActionButton>
    </DeviceRow>
  );
}

/** *New layout…* for this PC's screen, for a viewer open in a full-screen browser here. */
function ThisPcPanel() {
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((o) => !o), []);
  const screen = useMemo(() => ({ width: window.screen.width, height: window.screen.height }), []);
  return (
    <Panel>
      <h2>This PC</h2>
      <Muted>
        Screen {screen.width}×{screen.height}.{" "}
        <LinkButton type="button" onClick={toggle} aria-expanded={open}>
          {open ? "Cancel" : "New layout…"}
        </LinkButton>
      </Muted>
      {open && <NewLayoutForm deviceName="This PC" screen={screen} rotatable={false} />}
    </Panel>
  );
}

type Pending = { kind: "fix"; fix: SetupFix } | { kind: "revoke"; device: PairedDevice };

export function DevicesPage() {
  useDocumentTitle("SC Data Tunnel – Devices");
  const now = useNow();
  const { info, error, forbidden, startPairing, revoke } = useDevices();
  const { report, applyFix } = useSetupChecks(5000);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  /** Device ids known when pairing started, to notice the one that pairs. */
  const [watching, setWatching] = useState<Set<string> | null>(null);

  const firewall = useMemo(() => report?.checks.find((c) => c.id === FIREWALL_CHECK), [report]);

  useEffect(() => {
    if (!watching || !info) return;
    const added = info.devices.find((d) => !watching.has(d.id));
    if (added) {
      setWatching(null);
      setResult({ ok: true, message: `Paired: ${added.name}` });
    }
  }, [info, watching]);

  const start = useCallback(async () => {
    setBusy(true);
    setResult(null);
    try {
      setWatching(new Set(info?.devices.map((d) => d.id) ?? []));
      const started = await startPairing();
      if (typeof started === "string") setResult({ ok: false, message: started });
    } finally {
      setBusy(false);
    }
  }, [info, startPairing]);

  const askFix = useCallback((fix: SetupFix) => setPending({ kind: "fix", fix }), []);
  const askRevoke = useCallback((device: PairedDevice) => setPending({ kind: "revoke", device }), []);
  const cancel = useCallback(() => setPending(null), []);
  const dismissResult = useCallback(() => setResult(null), []);

  const confirm = useCallback(async () => {
    if (!pending) return;
    const action = pending;
    setPending(null);
    setBusy(true);
    setResult(null);
    try {
      if (action.kind === "fix") {
        setResult(await applyFix(action.fix.id));
      } else {
        const failed = await revoke(action.device.id);
        setResult(failed ? { ok: false, message: failed } : { ok: true, message: `Revoked ${action.device.name}.` });
      }
    } finally {
      setBusy(false);
    }
  }, [pending, applyFix, revoke]);

  return (
    <>
      <Bar>
        <h1>Devices</h1>
        <nav>
          <Link to="/view">Layouts</Link>
          <Link to="/edit">Edit layouts</Link>
          <Link to="/setup">Game setup</Link>
          <Link to="/settings">Settings</Link>
          <Link to="/debug/">Debug page →</Link>
        </nav>
      </Bar>
      <Main>
        <Intro>
          Phones, tablets and other PCs on your network can use sc-data-tunnel once they are paired. Unpaired devices
          only see the pairing page.
        </Intro>

        {forbidden && <Notice>Pairing and the device list are only available on the gaming PC. Open this page there.</Notice>}
        {error && !forbidden && <Notice>Can't reach sc-data-tunnel ({error}). Is it running?</Notice>}
        {result && (
          <Banner ok={result.ok} role="status">
            <span>{result.message}</span>
            <button type="button" aria-label="Dismiss" onClick={dismissResult}>
              ✕
            </button>
          </Banner>
        )}

        {info && (
          <>
            {info.lan && info.urls.length > 0 && (
              <Panel>
                <h2>Network address</h2>
                <Urls>
                  {info.urls.map((u) => (
                    <li key={u}>
                      <code>{u}</code>
                    </li>
                  ))}
                </Urls>
                {firewall && firewall.status !== "skipped" && (
                  <Checks>
                    <CheckRow check={firewall} highlight={firewall.status === "failed"} busy={busy} onFix={askFix} />
                  </Checks>
                )}
              </Panel>
            )}

            <PairingPanel info={info} now={now} onStart={start} starting={busy} />

            <Panel>
              <h2>Paired devices</h2>
              {info.devices.length === 0 ? (
                <Muted>None yet.</Muted>
              ) : (
                <DeviceList>
                  {info.devices.map((d) => (
                    <DeviceItem key={d.id} device={d} now={now} onRevoke={askRevoke} />
                  ))}
                </DeviceList>
              )}
            </Panel>

            <ThisPcPanel />
          </>
        )}
      </Main>

      {pending?.kind === "fix" && (
        <ConfirmDialog
          title={pending.fix.label}
          message={pending.fix.confirm}
          confirmLabel={pending.fix.label}
          onConfirm={confirm}
          onCancel={cancel}
        />
      )}
      {pending?.kind === "revoke" && (
        <ConfirmDialog
          title={`Revoke ${pending.device.name}?`}
          message="It loses access straight away and has to pair again to come back."
          confirmLabel="Revoke"
          danger
          onConfirm={confirm}
          onCancel={cancel}
        />
      )}
    </>
  );
}
