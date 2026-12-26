// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UpdatesCard } from "./UpdatesCard";
import type { UpdateState } from "./useUpdates";

// antd's form asks for the screen width, which jsdom doesn't have.
vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));

afterEach(cleanup);

/** 1.0.0 installed and checked, with a newer pre-release out. */
const STATE: UpdateState = {
  supported: true,
  installed: "1.0.0",
  channel: "release",
  latestRelease: "1.0.0",
  latestPrerelease: "1.1.0-beta.2",
  prereleaseIsNewer: true,
  releaseIsOlder: false,
  phase: "idle",
  downloading: null,
  checkedAt: "2026-12-26T14:02:00Z",
  error: null,
  ready: null,
};

function show(state: Partial<UpdateState> = {}, props: Partial<ComponentProps<typeof UpdatesCard>> = {}) {
  const handlers = { onCheck: vi.fn(), onInstall: vi.fn(), onChannel: vi.fn(), onCheckForUpdates: vi.fn() };
  const channel = props.channel ?? "auto";
  render(
    <UpdatesCard
      state={{ ...STATE, ...state }}
      error={null}
      installing={false}
      checkForUpdates
      checkItem={{}}
      channel={channel}
      savedChannel={channel}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

const release = () => screen.getByRole<HTMLInputElement>("radio", { name: /Latest release/ });
const prerelease = () => screen.getByRole<HTMLInputElement>("radio", { name: /Latest pre-release/ });

describe("UpdatesCard", () => {
  it("offers both versions when a newer pre-release is out", async () => {
    const { onChannel } = show();
    // Automatic shows as what it does.
    expect(release().checked).toBe(true);
    expect(screen.getByText("1.0.0")).toBeTruthy();
    expect(screen.getByText(/1\.1\.0-beta\.2/)).toBeTruthy();
    await userEvent.click(prerelease());
    expect(onChannel).toHaveBeenCalledExactlyOnceWith("prerelease");
  });

  it("greys the pre-release out when none is newer", () => {
    show({ latestPrerelease: "1.0.0-beta.8", prereleaseIsNewer: false });
    expect(prerelease().disabled).toBe(true);
    expect(screen.getByText("none newer than 1.0.0")).toBeTruthy();
  });

  it("keeps the pre-release selectable when it's the saved choice, or before a check", () => {
    show({ channel: "prerelease", prereleaseIsNewer: false }, { channel: "release", savedChannel: "prerelease" });
    expect(prerelease().disabled).toBe(false);
    cleanup();
    show({ checkedAt: null, latestRelease: null, latestPrerelease: null, prereleaseIsNewer: false });
    expect(prerelease().disabled).toBe(false);
  });

  it("says so when there is no release yet", () => {
    show({ installed: "1.0.0-beta.8", latestRelease: null }, { channel: "release" });
    expect(screen.getByText("none yet")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("no release to install yet");
  });

  it("explains going back, and installs what is ready", async () => {
    const { onInstall } = show({ installed: "1.1.0-beta.2", releaseIsOlder: true, ready: { version: "1.0.0", older: true } }, { channel: "release" });
    expect(screen.getByText(/goes back from 1\.1\.0-beta\.2 to 1\.0\.0/).textContent).toContain("backup");
    await userEvent.click(screen.getByRole("button", { name: "Restart to go back to 1.0.0" }));
    expect(onInstall).toHaveBeenCalledOnce();
  });

  it("doesn't install the old choice while another one isn't saved", () => {
    show({ channel: "prerelease", ready: { version: "1.1.0-beta.2", older: false } }, { channel: "release", savedChannel: "prerelease" });
    expect(screen.queryByRole("button", { name: /Restart to/ })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Check now" }).disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("save to use");
  });

  it("shows a failed check, and checks again", async () => {
    const { onCheck } = show({ error: "404 (Not Found)" });
    expect(screen.getByRole("status").textContent).toContain("404");
    await userEvent.click(screen.getByRole("button", { name: "Check now" }));
    expect(onCheck).toHaveBeenCalledOnce();
  });

  it("has no choice in copies that can't update", () => {
    show({ supported: false });
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/Only installed copies/)).toBeTruthy();
  });
});
