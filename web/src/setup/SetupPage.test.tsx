// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { App } from "antd";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SetupPage } from "./SetupPage";
import type { CheckStatus, SetupReport } from "./types";

const IDS = ["install", "envVar", "launcherRestarted", "userCfg", "gameActions", "gameRunning", "serviceRegistered", "portReachable", "framesFlowing", "firewall"];

let report: SetupReport;

beforeEach(() => {
  // antd asks for the screen width and watches sizes, which jsdom doesn't have.
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("fetch", (path: string) => Promise.resolve(path === "/setup/checks" ? Response.json(report) : Response.json({}, { status: 404 })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The page's link to the devices page, with the user's part done and the game not started, but for `statuses`. */
async function devicesCard(statuses: Record<string, CheckStatus> = {}) {
  const usual = (i: number): CheckStatus => (i < 4 ? "ok" : ["gameActions", "gameRunning", "firewall"].includes(IDS[i]) ? "waiting" : "skipped");
  report = { supported: true, firstProblem: null, checks: IDS.map((id, i) => ({ id, status: statuses[id] ?? usual(i), title: id, detail: "", manual: [], fix: null })) };
  render(
    <MemoryRouter>
      <App>
        <SetupPage />
      </App>
    </MemoryRouter>,
  );
  await screen.findByText("install");
  const card = screen.queryByRole("link", { name: /pair a phone or tablet/ });
  cleanup();
  return card;
}

it("leads on to the devices page once the user's part is done, before the game runs", async () => {
  expect((await devicesCard())?.getAttribute("href")).toBe("/devices");
});

it("does so whatever the firewall says, since the devices page helps with it", async () => {
  expect(await devicesCard({ firewall: "failed" })).not.toBeNull();
});

it("doesn't while a step is left, or telemetry failed", async () => {
  for (const id of ["install", "envVar", "launcherRestarted", "userCfg", "serviceRegistered", "portReachable"]) {
    expect(await devicesCard({ [id]: "failed" }), id).toBeNull();
  }
  expect(await devicesCard({ userCfg: "skipped" })).toBeNull();
});
