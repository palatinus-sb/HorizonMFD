// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "antd";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DevicesPage } from "./DevicesPage";
import type { DevicesInfo } from "./types";

let info: DevicesInfo;
let puts: Array<{ path: string; body: unknown }>;
let refuse: string | null;

beforeEach(() => {
  // antd asks for the screen width and watches sizes, which jsdom doesn't have.
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const seen = new Date().toISOString();
  info = { lan: true, urls: [], pairing: null, devices: [{ id: "d1", name: "Phone", pairedAt: seen, lastSeen: seen, screen: null, anyKey: false }] };
  puts = [];
  refuse = null;
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
    if (path === "/devices/list") return Promise.resolve(Response.json(info));
    if (init?.method !== "PUT") return Promise.resolve(Response.json({}, { status: 404 }));
    if (refuse) return Promise.resolve(Response.json({ error: refuse }, { status: 500 }));
    const body = JSON.parse(init.body as string) as { anyKey: boolean };
    puts.push({ path, body });
    info = { ...info, devices: info.devices.map((d) => ({ ...d, ...body })) };
    return Promise.resolve(new Response(null, { status: 204 }));
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = () =>
  render(
    <MemoryRouter>
      <App>
        <DevicesPage />
      </App>
    </MemoryRouter>,
  );
const anyKey = () => screen.findByRole("switch", { name: /May send any key/ });

it("lets a device send any key", async () => {
  show();
  expect((await anyKey()).getAttribute("aria-checked")).toBe("false");
  await userEvent.click(await anyKey());
  expect(puts).toEqual([{ path: "/devices/d1", body: { anyKey: true } }]);
  expect((await anyKey()).getAttribute("aria-checked")).toBe("true");
});

it("stays off and says why when that fails", async () => {
  refuse = "The disk is full";
  show();
  await userEvent.click(await anyKey());
  expect(await screen.findByText("The disk is full")).toBeTruthy();
  expect((await anyKey()).getAttribute("aria-checked")).toBe("false");
});
