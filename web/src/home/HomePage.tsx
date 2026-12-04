import styled from "@emotion/styled";
import { Alert, Badge, Card, Col, Row, Typography } from "antd";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { settle } from "../api";
import type { DevicesInfo } from "../devices/types";
import type { LayoutSummary } from "../layout/types";
import type { SetupReport } from "../setup/types";
import { useSetupChecks } from "../setup/useSetupChecks";
import { AppShell, Intro, NAV_PAGES } from "../ui/AppShell";
import { Attribution } from "../ui/Attribution";
import { useClientKind } from "../ui/useClientKind";
import { useDocumentTitle } from "../useDocumentTitle";

/** CIG's fan project notice, for every visitor (phones and tablets too), at the foot of the page. */
const Disclaimer = styled(Alert)`
  margin-top: 32px;
`;

type Tone ="success" | "processing" | "warning" | "error" | "default";

const DESCRIPTIONS: Record<string, string> = {
  "/view": "Open a layout full screen, to see telemetry and press its buttons.",
  "/edit": "Make, change, import and export layouts.",
  "/devices": "Pair phones and tablets, and make a layout for one.",
  "/setup": "Turn on the game's telemetry and check each step until data arrives.",
  "/settings": "Ports, the LAN, backups and the game's protos.",
  "/debug/": "The raw telemetry, as it arrives.",
};

/** A JSON GET that resolves to null on any failure: the cards are a summary, each page shows the details. */
function useJson<T>(url: string | null): T | null {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    if (url === null) return;
    let cancelled = false;
    void settle(async () => {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as T;
    }).then((result) => {
      if (!cancelled && result.ok) setValue(result.value);
    });
    return () => {
      cancelled = true;
    };
  }, [url]);
  return value;
}

/**
 * The setup card's line for the first check that isn't done, saying where things stand. The checks' own titles
 * (SetupChecker.cs) name the goal ("Game running"): on the setup page an icon beside them says whether it is met,
 * but alone on this card they would read as if it were.
 */
const SETUP_LINES: Record<string, { failed: string; waiting: string }> = {
  install: { failed: "Star Citizen install not found", waiting: "Looking for the Star Citizen install" },
  envVar: { failed: "Telemetry switch (GRPC_CLIENT_SERVER_ENABLED) is off", waiting: "Checking the telemetry switch" },
  launcherRestarted: { failed: "Restart the RSI Launcher (or the game) to turn telemetry on", waiting: "Waiting for the RSI Launcher to restart" },
  userCfg: { failed: "Telemetry not enabled in user.cfg", waiting: "Checking user.cfg" },
  gameRunning: { failed: "Star Citizen isn't running", waiting: "Waiting for you to start the game" },
  serviceRegistered: { failed: "The game's telemetry service didn't start", waiting: "Game started, waiting for its telemetry service" },
  portReachable: { failed: "Can't connect to the game", waiting: "Waiting to connect (it starts once you're in-game)" },
  framesFlowing: { failed: "No telemetry from the game", waiting: "Connected, waiting for data (starts once you've spawned)" },
  firewall: { failed: "Telemetry flowing, but the firewall blocks phones and tablets", waiting: "Telemetry flowing" },
};

function setupStatus(report: SetupReport | null, error: string | null): [Tone, string] {
  if (error) return ["error", "Can't reach StarMFD. Is it running?"];
  if (!report) return ["default", "Checking…"];
  if (!report.supported) return ["default", "No automatic checks on this system: follow the manual steps"];
  const problem = report.checks.find((c) => c.id === report.firstProblem);
  // The firewall is about phones and tablets, not telemetry: only a block (failed) is a problem here, and the
  // setup page says "All set" the same way.
  if (!problem || (problem.id === "firewall" && problem.status !== "failed")) return ["success", "All set: telemetry is flowing"];
  const lines = SETUP_LINES[problem.id];
  if (problem.status === "waiting") return ["processing", lines?.waiting ?? `Waiting: ${problem.title}`];
  return [problem.id === "firewall" ? "warning" : "error", lines?.failed ?? `Needs attention: ${problem.title}`];
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Polls nothing it doesn't show: the setup checks only run on the PC. */
function PcStatus({ children }: { children: (setup: [Tone, string]) => ReactNode }) {
  const { report, error } = useSetupChecks(5000);
  return children(setupStatus(report, error));
}

/** `/`: a card per page, each with a one-line status. Phones and tablets only get the layouts. */
export function HomePage() {
  useDocumentTitle("StarMFD");
  const client = useClientKind();
  const local = client === "local";
  const layouts = useJson<{ layouts: LayoutSummary[] }>(client ? "/layouts" : null)?.layouts ?? null;
  const devices = useJson<DevicesInfo>(local ? "/devices/list" : null);

  const pages = NAV_PAGES.filter((p) => p.path !== "/" && (!p.pcOnly || local));

  const render = (setup: [Tone, string] | null) => {
    const status: Record<string, [Tone, string] | null> = {
      "/view": layouts ? ["default", count(layouts.length, "layout", "layouts")] : null,
      "/edit": null,
      "/devices": devices
        ? [devices.lan ? "default" : "warning", devices.lan ? count(devices.devices.length, "device paired", "devices paired") : "Only this PC can connect (LAN is off)"]
        : null,
      "/setup": setup,
      "/settings": null,
      "/debug/": null,
    };
    return (
      <Row gutter={[16, 16]}>
        {pages.map((page) => {
          const line = status[page.path];
          return (
            <Col key={page.path} xs={24} sm={12} lg={8}>
              <Link to={page.path}>
                <Card hoverable className="nav-card" style={{ height: "100%" }}>
                  <Card.Meta
                    avatar={<span style={{ fontSize: 22 }}>{page.icon}</span>}
                    title={page.label}
                    description={DESCRIPTIONS[page.path]}
                  />
                  {line && (
                    <div style={{ marginTop: 12 }}>
                      <Badge
                        status={line[0]}
                        // Waiting pulses in yellow, not antd's blue: it is "not there yet", between done and broken.
                        color={line[0] === "processing" ? "var(--ant-color-warning)" : undefined}
                        text={<Typography.Text type="secondary">{line[1]}</Typography.Text>}
                      />
                    </div>
                  )}
                </Card>
              </Link>
            </Col>
          );
        })}
      </Row>
    );
  };

  return (
    <AppShell title="StarMFD">
      <Intro>
        {local
          ? "Star Citizen telemetry on your phones and tablets. Start with the game setup, then pair a device and give it a layout."
          : "Pick a layout to show on this device."}
      </Intro>
      {local ? <PcStatus>{render}</PcStatus> : render(null)}
      <Disclaimer
        type="warning"
        showIcon
        title="Made by the Community"
        description="StarMFD is an unofficial Star Citizen fan project, not affiliated with the Cloud Imperium group of companies, and not endorsed or approved by CIG: use it at your own discretion. All content not authored by its host or users is property of its respective owners."
      />
      <Attribution />
    </AppShell>
  );
}
