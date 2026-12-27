import { CheckCircleFilled, MobileOutlined } from "@ant-design/icons";
import { App, Button, Divider, Flex, Tag, Typography } from "antd";
import { useState } from "react";
import { CheckRow } from "./CheckRow";
import type { SetupFix, SetupReport } from "./types";
import { useSetupChecks } from "./useSetupChecks";
import { AppShell, Intro } from "../ui/AppShell";
import { LinkButton } from "../ui/LinkButton";
import { NavCard } from "../ui/NavCard";
import { useNotice } from "../ui/notices";
import { useDocumentTitle } from "../useDocumentTitle";

const DISABLE_FIX: SetupFix = {
  id: "disable",
  label: "Disable telemetry",
  confirm:
    "Remove the GRPC_CLIENT_SERVER_ENABLED variable and the user.cfg lines HorizonMFD added, including the one for game actions? Lines you wrote yourself are kept, and so is what you set in the game's own options.",
};

/** Telemetry flows without these: only a failure counts. The firewall is about phones and tablets. */
const OPTIONAL = ["firewall", "gameActions"];

/** The checks for what the user sets up; the others follow from them once the game runs. */
const USER_STEPS = ["install", "envVar", "launcherRestarted", "userCfg"];

/**
 * Whether the user's part is done, though the game may still have to start and send data. The firewall
 * doesn't count: it is about phones and tablets, and the devices page helps with it.
 */
function isSetUp(report: SetupReport): boolean {
  return report.supported && report.checks.every((c) => (USER_STEPS.includes(c.id) ? c.status === "ok" : c.id === "firewall" || c.status !== "failed"));
}

export function SetupPage() {
  useDocumentTitle("HorizonMFD – Game setup");
  const { modal, notification } = App.useApp();
  const { report, error, applyFix } = useSetupChecks();
  const [busy, setBusy] = useState(false);

  const allOk = !!report && report.checks.every((c) => c.status === "ok" || (OPTIONAL.includes(c.id) && c.status !== "failed"));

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

  useNotice(notification, "setup-unreachable", error ? { tone: "warning", title: `Can't reach HorizonMFD (${error}). Is it running?` } : null);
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
        Star Citizen only sends telemetry, and lets buttons trigger game actions, once that is turned on. These checks run in order and update by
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
          {isSetUp(report) && (
            <NavCard
              to="/devices"
              icon={<MobileOutlined />}
              title="Next: pair a phone or tablet"
              description="The game is set up. Scan a code with your device to open your cockpit on it."
            />
          )}
        </Flex>
      )}

      {report?.supported && (
        <>
          <Divider />
          <Flex wrap align="center" justify="space-between" gap={12}>
            <Typography.Text type="secondary">Turn it all off again: removes only what HorizonMFD added.</Typography.Text>
            <Button danger disabled={busy} onClick={askDisable}>
              {DISABLE_FIX.label}
            </Button>
          </Flex>
        </>
      )}
    </AppShell>
  );
}
