// @vitest-environment jsdom
import { HubConnectionBuilder, HubConnectionState, type HubConnection, type IRetryPolicy } from "@microsoft/signalr";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HubProvider, useHub, useHubEvent } from "./HubProvider";

type Listener = (payload: unknown) => void;

/** What HubProvider uses of a connection, driven by the tests. */
class FakeHub {
  state = HubConnectionState.Disconnected;
  retry!: IRetryPolicy;
  listeners = new Map<string, Set<Listener>>();
  subscriptions = 0;
  start = vi.fn(async () => {
    if (startError) throw startError;
    this.state = HubConnectionState.Connected;
    await Promise.resolve();
  });
  stop = vi.fn(() => Promise.resolve());
  reconnecting: () => void = () => undefined;
  reconnected: () => void = () => undefined;
  onreconnecting(f: () => void) { this.reconnecting = f; }
  onreconnected(f: () => void) { this.reconnected = f; }
  onclose() { /* not used here */ }
  on(method: string, f: Listener) {
    this.subscriptions++;
    this.listeners.set(method, (this.listeners.get(method) ?? new Set()).add(f));
  }
  off(method: string, f: Listener) { this.listeners.get(method)?.delete(f); }
  emit(method: string, payload: unknown) { this.listeners.get(method)?.forEach((f) => f(payload)); }
}

let hub: FakeHub;
let startError: Error | null;
/** Who /pair/status says this browser is; null when the PC can't be reached. */
let client: "local" | "paired" | "anonymous" | null;

beforeEach(() => {
  vi.useFakeTimers();
  hub = new FakeHub();
  startError = null;
  client = "paired";
  vi.spyOn(HubConnectionBuilder.prototype, "withAutomaticReconnect").mockImplementation(function (this: HubConnectionBuilder, policy?: unknown) {
    hub.retry = policy as IRetryPolicy;
    return this;
  });
  vi.spyOn(HubConnectionBuilder.prototype, "build").mockImplementation(() => hub as unknown as HubConnection);
  vi.stubGlobal("fetch", vi.fn(() => (client ? Promise.resolve(Response.json({ client })) : Promise.reject(new TypeError("Failed to fetch")))));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settled = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

function State() {
  return <p role="status">{useHub().state}</p>;
}
const shown = () => screen.getByRole("status").textContent;
const show = () =>
  render(
    <HubProvider>
      <State />
    </HubProvider>,
  );

describe("the connection state", () => {
  it("opens", async () => {
    show();
    expect(shown()).toBe("connecting");
    await settled();
    expect(shown()).toBe("open");
  });

  // SignalR's error for a refused connection doesn't have the status code.
  it("is unpaired when the server turns this device away, and opens once it's paired", async () => {
    startError = new Error("Failed to complete negotiation with the server");
    client = "anonymous";
    show();
    await settled();
    expect(shown()).toBe("unpaired");
    startError = null;
    client = "paired";
    await settled(60_000);
    expect(shown()).toBe("open");
  });

  it("keeps connecting while the PC can't be reached", async () => {
    startError = new Error("Failed to fetch");
    client = null;
    show();
    await settled();
    expect(shown()).toBe("connecting");
  });

  it("becomes unpaired when the device is revoked while connected", async () => {
    show();
    await settled();
    client = "anonymous";
    hub.state = HubConnectionState.Reconnecting;
    act(() => {
      hub.retry.nextRetryDelayInMilliseconds({ previousRetryCount: 0, elapsedMilliseconds: 0, retryReason: new Error("closed") });
      hub.reconnecting();
    });
    expect(shown()).toBe("reconnecting");
    await settled();
    expect(shown()).toBe("unpaired");
  });

  it("stops the connection with the page", async () => {
    const { unmount } = show();
    await settled();
    unmount();
    expect(hub.stop).toHaveBeenCalledOnce();
  });
});

describe("useHubEvent", () => {
  it("calls the latest handler without subscribing again", async () => {
    const got: string[] = [];
    function Page({ name }: { name: string }) {
      useHubEvent<number>("update", (n) => got.push(`${name} ${n}`));
      return null;
    }
    const view = (name: string) => (
      <HubProvider>
        <Page name={name} />
      </HubProvider>
    );
    const { rerender, unmount } = render(view("first"));
    await settled();
    hub.emit("update", 1);
    rerender(view("second"));
    hub.emit("update", 2);
    expect(got).toEqual(["first 1", "second 2"]);
    expect(hub.subscriptions).toBe(1);
    unmount();
    expect(hub.listeners.get("update")?.size).toBe(0);
  });
});
