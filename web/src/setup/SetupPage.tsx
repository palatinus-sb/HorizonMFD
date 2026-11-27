import { CheckCircleFilled } from "@ant-design/icons";
import { App, Button, Divider, Flex, Tag, Typography } from "antd";
import { useState } from "react";
import { CheckRow } from "./CheckRow";
import type { SetupFix } from "./types";
import { useSetupChecks } from "./useSetupChecks";
import { AppShell, Intro } from "../ui/AppShell";
import { LinkButton } from "../ui/LinkButton";
import { useNotice } from "../ui/notices";
import { useDocumentTitle } from "../useDocumentTitle";

const DISABLE_FIX: SetupFix = {
  id: "disable",
  label: "Disable telemetry",
  confirm:
    "Remove the GRPC_CLIENT_SERVER_ENABLED variable and the user.cfg lines sc-data-tunnel added? Lines you wrote yourself are kept.",
};

export function SetupPage() {
  useDocumentTitle("SC Data Tunnel – Game setup");
  const { modal, notification } = App.useApp();
  const { report, error, applyFix } = useSetupChecks();
  const [busy, setBusy] = useState(false);

  // The firewall check is about phones and tablets, not telemetry: only a failure (blocked) counts here.
  const allOk = !!report && report.checks.every((c) => c.status === "ok" || (c.id === "firewall" && c.status !== "failed"));

  const run = async (fix: SetupFix) => {
    setBusy(true);
    // applyFix doesn't throw: failures come back as the result.
    const result = await applyFix(fix.id);
    notification.open({ type: result.ok ? "success" : "error", title: result.message });
    setBusy(false);
  };

  const ask = (fix: SetupFix) => {
    const danger = fix.id === DISABLE_FIX.id;
    modal.confirm({
      title: fix.label,
      content: fix.confirm,
      okText: fix.label,
      okButtonProps: { danger },
      onOk: () => void run(fix),
    });
  };

  const askDisable = () => ask(DISABLE_FIX);

  useNotice(notification, "setup-unreachable", error ? { tone: "warning", title: `Can't reach sc-data-tunnel (${error}). Is it running?` } : null);
  useNotice(
    notification,
    "setup-unsupported",
    report && !report.supported ? { tone: "warning", title: "Setup checks aren't supported on this platform yet. Follow the manual steps instead." } : null,
  );

  return (
    <AppShell
      title="Game setup"
      extra={
        <>
          {allOk && (
            <Tag color="success" icon={<CheckCircleFilled />} role="status">
              All set: telemetry is flowing
            </Tag>
          )}
          <LinkButton to="/debug/">Debug page</LinkButton>
        </>
      }
    >
      <Intro>
        Star Citizen only sends telemetry when its gRPC server is turned on. These checks run in order and update by
        themselves. Fix the first one that needs attention, then carry on down the list. Nothing is changed until you
        confirm it.
      </Intro>

      {report && (
        <Flex vertical gap={8}>
          {report.checks.map((check, i) => (
            <CheckRow
              key={check.id}
              check={check}
              index={i}
              highlight={check.id === report.firstProblem}
              busy={busy}
              onFix={ask}
            />
          ))}
        </Flex>
      )}

      {report?.supported && (
        <>
          <Divider />
          <Flex wrap align="center" justify="space-between" gap={12}>
            <Typography.Text type="secondary">Turn it all off again: removes only what sc-data-tunnel added.</Typography.Text>
            <Button danger disabled={busy} onClick={askDisable}>
              {DISABLE_FIX.label}
            </Button>
          </Flex>
        </>
      )}
    </AppShell>
  );
}
