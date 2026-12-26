import styled from "@emotion/styled";
import { App, Button, Card, Flex, Form, Input, Typography } from "antd";
import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { errorMessage } from "../api";
import { measureScreen } from "../hub/useScreenReport";
import { LinkButton } from "../ui/LinkButton";
import { useNotice } from "../ui/notices";
import { NoticeIndicator } from "../ui/NoticeIndicator";
import { fetchPairStatus, forgetPairStatus } from "../ui/useClientKind";
import { useDocumentTitle } from "../useDocumentTitle";
import type { PairStatus } from "./types";

/** A phone or tablet is paired to show layouts. */
const AFTER_PAIRING = "/view";

const CODE_LENGTH = 6;

const Page = styled.main`
  max-width: 440px;
  margin: 0 auto;
  padding: 32px 16px 40px;

  /* 16px stops iOS Safari zooming in on focus. */
  & input {
    font-size: 16px;
  }
`;

/** Digits only: a code may come with spaces or dashes (typed, or from the QR code's address). */
function digits(text: string): string {
  return text.replace(/\D/g, "").slice(0, CODE_LENGTH);
}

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

/** `/pair`: an unpaired device's only page, so it has no menu. */
export function PairPage() {
  useDocumentTitle("StarMFD – Pair this device");
  const navigate = useNavigate();
  const { notification } = App.useApp();
  const [params] = useSearchParams();
  const [status, setStatus] = useState<PairStatus | null>(null);
  const [code, setCode] = useState(() => digits(params.get("code") ?? ""));
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoSubmitted = useRef(false);

  const submit = async (codeToSend: string, nameToSend: string) => {
    setBusy(true);
    setError(null);
    const failed = await claim(codeToSend, nameToSend);
    setBusy(false);
    if (failed) {
      setError(failed);
      return;
    }
    forgetPairStatus();
    void navigate(AFTER_PAIRING, { replace: true });
  };

  const submitFromLink = useEffectEvent((linkCode: string, suggestedName: string) => void submit(linkCode, suggestedName));
  useEffect(() => {
    let cancelled = false;
    fetchPairStatus()
      .then((body) => {
        if (cancelled) return;
        setStatus(body);
        setName((current) => current || body.suggestedName);
        // From the QR code: the code is in the address, so pair straight away.
        const fromLink = params.get("code");
        if (body.client === "anonymous" && fromLink && !autoSubmitted.current) {
          autoSubmitted.current = true;
          submitFromLink(fromLink, body.suggestedName);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [params]);

  const onSubmit = () => {
    if (code.length === CODE_LENGTH) void submit(code, name);
  };
  const onName = (e: ChangeEvent<HTMLInputElement>) => setName(e.target.value);

  useNotice(
    notification,
    "pair-status",
    status?.client === "local"
      ? {
          tone: "info",
          title: "This is the gaming PC, which needs no pairing.",
          description: "To pair a phone or tablet, open Devices.",
          actions: (
            <LinkButton to="/devices">
              Devices
            </LinkButton>
          ),
        }
      : status?.client === "paired"
        ? {
            tone: "success",
            title: `This device is paired as ${status.name ?? "a device"}.`,
            actions: (
              <LinkButton type="primary" to={AFTER_PAIRING}>
                Continue
              </LinkButton>
            ),
          }
        : null,
  );
  useNotice(notification, "pair-error", error ? { tone: "error", title: error } : null);

  return (
    <Page>
      <Flex align="center" justify="space-between">
        <Typography.Title level={3}>Pair this device</Typography.Title>
        <NoticeIndicator />
      </Flex>
      <Flex vertical gap={16}>
        <Typography.Text type="secondary">
          On the gaming PC, open the StarMFD tray menu and choose <strong>Pair a device…</strong>. Then scan the
          QR code it shows, or enter its 6-digit code here.
        </Typography.Text>

        <Card>
          <Form layout="vertical" onFinish={onSubmit}>
            <Form.Item label="Code">
              <Input.OTP length={CODE_LENGTH} value={code} onChange={setCode} formatter={digits} size="large" autoFocus />
            </Form.Item>
            <Form.Item label="Name for this device">
              <Input name="name" value={name} onChange={onName} maxLength={40} size="large" />
            </Form.Item>
            <Button type="primary" htmlType="submit" size="large" loading={busy} disabled={code.length !== CODE_LENGTH}>
              {busy ? "Pairing…" : "Pair"}
            </Button>
          </Form>
        </Card>

        <Typography.Text type="secondary">
          Added the viewer to your home screen? The home screen app keeps its own sign-in, separate from the browser, so
          pair it once more from there.
        </Typography.Text>
      </Flex>
    </Page>
  );
}
