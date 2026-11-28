import { describe, expect, it } from "vitest";
import type { InputAction, Widget } from "../layout/types";
import { createHubDispatcher, type HubLike, type RejectedPress } from "./InputDispatcher";

const tap: InputAction = { kind: "tap", keys: { modifiers: [], key: "n" } };
const widget = (id: string): Widget => ({ id, kind: "touch-button", label: id, position: { x: 0, y: 0, w: 1, h: 1 }, action: tap });

class FakeHub implements HubLike {
  state: HubLike["state"] = "Connected";
  calls: Array<{ method: string; args: unknown[] }> = [];
  result: unknown = { ok: true };
  error: Error | null = null;

  invoke<T>(method: string, ...args: unknown[]): Promise<T> {
    this.calls.push({ method, args });
    return this.error ? Promise.reject(this.error) : Promise.resolve(this.result as T);
  }

  send(method: string, ...args: unknown[]): Promise<void> {
    this.calls.push({ method, args });
    return Promise.resolve();
  }
}

function setup() {
  const hub = new FakeHub();
  const rejected: RejectedPress[] = [];
  let n = 0;
  const dispatcher = createHubDispatcher(hub, (r) => rejected.push(r), () => `id${++n}`);
  return { hub, rejected, dispatcher };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createHubDispatcher", () => {
  it("pairs each release with its press", () => {
    const { hub, dispatcher } = setup();
    dispatcher.press(widget("a"), tap);
    dispatcher.press(widget("b"), tap);
    dispatcher.release(widget("a"));
    dispatcher.release(widget("b"));
    expect(hub.calls).toEqual([
      { method: "Press", args: [{ pressId: "id1", action: tap }] },
      { method: "Press", args: [{ pressId: "id2", action: tap }] },
      { method: "Release", args: ["id1"] },
      { method: "Release", args: ["id2"] },
    ]);
  });

  it("ignores a release without a press", () => {
    const { hub, dispatcher } = setup();
    dispatcher.release(widget("a"));
    dispatcher.press(widget("a"), tap);
    dispatcher.release(widget("a"));
    dispatcher.release(widget("a"));
    expect(hub.calls.map((c) => c.method)).toEqual(["Press", "Release"]);
  });

  it("reports the server's reason", async () => {
    const { hub, rejected, dispatcher } = setup();
    hub.result = { ok: false, reason: "notFocused" };
    dispatcher.press(widget("a"), tap);
    await flush();
    expect(rejected).toEqual([{ widget: widget("a"), reason: "notFocused" }]);
  });

  it("rejects presses straight away while disconnected, without sending", () => {
    const { hub, rejected, dispatcher } = setup();
    hub.state = "Reconnecting";
    dispatcher.press(widget("a"), tap);
    dispatcher.release(widget("a"));
    expect(hub.calls).toEqual([]);
    expect(rejected.map((r) => r.reason)).toEqual(["disconnected"]);
  });

  it("passes on the server's message for an invalid action", async () => {
    const { hub, rejected, dispatcher } = setup();
    hub.error = new Error(`An unexpected error occurred invoking 'Press' on the server. HubException: Unknown key "nope".`);
    dispatcher.press(widget("a"), tap);
    await flush();
    expect(rejected).toEqual([{ widget: widget("a"), reason: "invalid", detail: `Unknown key "nope".` }]);
  });
});
