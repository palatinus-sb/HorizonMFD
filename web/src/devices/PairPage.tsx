import styled from "@emotion/styled";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { errorMessage } from "../api";
import { Banner, Bar, Intro, Main, Notice, Panel } from "../components/Page";
import { measureScreen } from "../hub/useScreenReport";
import { ActionButton } from "../setup/CheckRow";
import { useDocumentTitle } from "../useDocumentTitle";
import type { PairStatus } from "./types";

/** A phone or tablet is paired to show layouts. */
const AFTER_PAIRING = "/view";

const Form = styled.form`
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-width: 360px;

  & label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    color: #9aa5b1;
  }
  & input {
    padding: 10px 12px;
    border: 1px solid #3a434f;
    border-radius: 6px;
    background: #0f1216;
    color: #e6edf3;
    font: inherit;
    font-size: 16px; /* 16px stops iOS Safari zooming in on focus */
  }
  & input[name="code"] {
    font-size: 28px;
    letter-spacing: 0.2em;
    font-variant-numeric: tabular-nums;
  }
  & > button {
    align-self: flex-start;
    padding: 10px 18px;
    font-size: 16px;
  }
`;

/**
 * Sends the code to the server, which sets this device's token cookie. The screen goes along so the
 * PC can make a layout for this device straight away. Returns null when paired, else the error.
 */
async function claim(code: string, name: string): Promise<string | null> {
  try {
    const res = await fetch("/pair/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, name, screen: measureScreen() }),
    });
    if (res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return body.error ?? `HTTP ${res.status}`;
  } catch (e) {
    return errorMessage(e);
  }
}

export function PairPage() {
  useDocumentTitle("SC Data Tunnel – Pair this device");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [status, setStatus] = useState<PairStatus | null>(null);
  const [code, setCode] = useState(() => params.get("code") ?? "");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoSubmitted = useRef(false);

  const submit = async (codeToSend: string, nameToSend: string) => {
    setBusy(true);
    setError(null);
    const failed = await claim(codeToSend, nameToSend);
    setBusy(false);
    if (failed) setError(failed);
    else void navigate(AFTER_PAIRING, { replace: true });
  };

  useEffect(() => {
    let cancelled = false;
    fetch("/pair/status", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<PairStatus>) : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((body) => {
        if (cancelled) return;
        setStatus(body);
        setName((current) => current || body.suggestedName);
        // From the QR code: the code is in the address, so pair straight away.
        const fromLink = params.get("code");
        if (body.client === "anonymous" && fromLink && !autoSubmitted.current) {
          autoSubmitted.current = true;
          void submit(fromLink, body.suggestedName);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [params, submit]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit(code, name);
  };
  const onCode = (e: ChangeEvent<HTMLInputElement>) => setCode(e.target.value);
  const onName = (e: ChangeEvent<HTMLInputElement>) => setName(e.target.value);

  return (
    <>
      <Bar>
        <h1>Pair this device</h1>
      </Bar>
      <Main>
        {status?.client === "local" && (
          <Notice>
            This is the gaming PC, which needs no pairing. To pair a phone or tablet, open{" "}
            <Link to="/devices">Devices</Link>.
          </Notice>
        )}
        {status?.client === "paired" && (
          <Banner ok role="status">
            <span>
              This device is paired as <strong>{status.name}</strong>. <Link to={AFTER_PAIRING}>Continue →</Link>
            </span>
          </Banner>
        )}
        {error && (
          <Banner ok={false} role="alert">
            <span>{error}</span>
          </Banner>
        )}

        <Intro>
          On the gaming PC, open the sc-data-tunnel tray menu and choose <strong>Pair a device…</strong>. Then scan the
          QR code it shows, or enter its 6-digit code here.
        </Intro>

        <Panel>
          <Form onSubmit={onSubmit}>
            <label>
              Code
              <input
                name="code"
                value={code}
                onChange={onCode}
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9 \-]*"
                maxLength={9}
                required
                autoFocus
              />
            </label>
            <label>
              Name for this device
              <input name="name" value={name} onChange={onName} maxLength={40} />
            </label>
            <ActionButton type="submit" disabled={busy}>
              {busy ? "Pairing…" : "Pair"}
            </ActionButton>
          </Form>
        </Panel>
        <Intro>
          Added the viewer to your home screen? The home screen app keeps its own sign-in, separate from the browser, so pair it once more
          from there.
        </Intro>
      </Main>
    </>
  );
}
