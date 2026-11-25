import styled from "@emotion/styled";
import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router";
import { ActionButton, CheckRow } from "./CheckRow";
import { ConfirmDialog } from "./ConfirmDialog";
import type { SetupFix } from "./types";
import { useSetupChecks } from "./useSetupChecks";
import { Banner, Bar, Intro, Main, Notice } from "../components/Page";
import { useDocumentTitle } from "../useDocumentTitle";

const DISABLE_FIX: SetupFix = {
  id: "disable",
  label: "Disable telemetry",
  confirm:
    "Remove the GRPC_CLIENT_SERVER_ENABLED variable and the user.cfg lines sc-data-tunnel added? Lines you wrote yourself are kept.",
};

const List = styled.ol`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
`;

const Footer = styled.section`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 28px;
  padding-top: 16px;
  border-top: 1px solid #2a313b;
  color: #9aa5b1;
`;

export function SetupPage() {
  useDocumentTitle("SC Data Tunnel – Game setup");
  const { report, error, applyFix } = useSetupChecks();
  const [pending, setPending] = useState<SetupFix | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  // The firewall check is about phones and tablets, not telemetry: only a failure (blocked) counts here.
  const allOk = useMemo(
    () => !!report && report.checks.every((c) => c.status === "ok" || (c.id === "firewall" && c.status !== "failed")),
    [report],
  );

  const confirm = useCallback(async () => {
    if (!pending) return;
    const fix = pending;
    setPending(null);
    setBusy(true);
    setResult(null);
    try {
      setResult(await applyFix(fix.id));
    } finally {
      setBusy(false);
    }
  }, [pending, applyFix]);

  const cancel = useCallback(() => setPending(null), []);
  const dismissResult = useCallback(() => setResult(null), []);
  const askDisable = useCallback(() => setPending(DISABLE_FIX), []);

  return (
    <>
      <Bar>
        <h1>Game setup</h1>
        <nav>
          <Link to="/devices">Devices</Link>
          <Link to="/debug/">Debug page →</Link>
        </nav>
      </Bar>
      <Main>
        <Intro>
          Star Citizen only sends telemetry when its gRPC server is turned on. These checks run in order and update
          by themselves. Fix the first one that needs attention, then carry on down the list. Nothing is changed
          until you confirm it.
        </Intro>

        {error && <Notice>Can't reach sc-data-tunnel ({error}). Is it running?</Notice>}
        {report && !report.supported && (
          <Notice>Setup checks aren't supported on this platform yet. Follow the manual steps instead.</Notice>
        )}
        {result && (
          <Banner ok={result.ok} role="status">
            <span>{result.message}</span>
            <button type="button" aria-label="Dismiss" onClick={dismissResult}>
              ✕
            </button>
          </Banner>
        )}
        {allOk && (
          <Banner ok role="status">
            <span>All set: telemetry is flowing.</span>
          </Banner>
        )}

        {report && (
          <List>
            {report.checks.map((check, i) => (
              <CheckRow
                key={check.id}
                check={check}
                index={i}
                highlight={check.id === report.firstProblem}
                busy={busy}
                onFix={setPending}
              />
            ))}
          </List>
        )}

        {report?.supported && (
          <Footer>
            <span>Turn it all off again: removes only what sc-data-tunnel added.</span>
            <ActionButton type="button" danger disabled={busy} onClick={askDisable}>
              {DISABLE_FIX.label}
            </ActionButton>
          </Footer>
        )}
      </Main>

      {pending && (
        <ConfirmDialog
          title={pending.label}
          message={pending.confirm}
          confirmLabel={pending.label}
          danger={pending.id === DISABLE_FIX.id}
          onConfirm={confirm}
          onCancel={cancel}
        />
      )}
    </>
  );
}
