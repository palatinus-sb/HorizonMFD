import { describe, expect, it } from "vitest";
import type { InputAction, Widget } from "../layout/types";
import { createHubDispatcher, WaitingPresses, type HubLike, type RejectedPress } from "./InputDispatcher";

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
  const makeId = () => `id${++n}`;
  const waiting = new WaitingPresses();
  const on = new Set<string>();
  const dispatcher = createHubDispatcher(hub, "mine", (r) => rejected.push(r), waiting, (w, part) => on.has(`${w.id}${part}`), makeId);
  return { hub, rejected, dispatcher, waiting, makeId, on };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createHubDispatcher", () => {
  it("names the button, not its keys, and pairs each release with its press", () => {
    const { hub, dispatcher } = setup();
    const releaseA = dispatcher.press(widget("a"), 0);
    const releaseB = dispatcher.press(widget("b"), 1);
    releaseA();
    releaseB();
    expect(hub.calls).toEqual([
      { method: "PressWidget", args: [{ pressId: "id1", layoutId: "mine", widgetId: "a", part: 0 }] },
      { method: "PressWidget", args: [{ pressId: "id2", layoutId: "mine", widgetId: "b", part: 1 }] },
      { method: "Release", args: ["id1"] },
      { method: "Release", args: ["id2"] },
    ]);
  });

  it("says whether its function is on, for a button that then does something else", () => {
    const { hub, dispatcher, on } = setup();
    const lights = (id: string, offAction?: string): Widget => ({ ...widget(id), action: { kind: "scAction", action: "v_lights_on", ...(offAction && { offAction }) } }) as Widget;
    dispatcher.press(lights("a", "v_lights_off"), 0);
    on.add("a0").add("b0");
    dispatcher.press(lights("a", "v_lights_off"), 0);
    dispatcher.press(lights("b"), 0);
    expect(hub.calls.map((c) => (c.args[0] as { on?: boolean }).on)).toEqual([false, true, undefined]);
  });

  it("releases a press only once", () => {
    const { hub, dispatcher } = setup();
    const release = dispatcher.press(widget("a"), 0);
    release();
    release();
    expect(hub.calls.map((c) => c.method)).toEqual(["PressWidget", "Release"]);
  });

  it("still releases after the viewer made a new dispatcher mid-press", () => {
    const { hub, dispatcher, makeId } = setup();
    const release = dispatcher.press(widget("a"), 0);
    // The viewer page builds a new dispatcher when its callbacks change; the old press must still let go.
    createHubDispatcher(hub, "mine", () => undefined, new WaitingPresses(), () => false, makeId);
    release();
    expect(hub.calls.at(-1)).toEqual({ method: "Release", args: ["id1"] });
  });

  it("reports the server's reason", async () => {
    const { hub, rejected, dispatcher } = setup();
    hub.result = { ok: false, reason: "notFocused" };
    dispatcher.press(widget("a"), 0);
    await flush();
    expect(rejected).toEqual([{ widget: widget("a"), reason: "notFocused" }]);
  });

  it("rejects presses straight away while disconnected, without sending", () => {
    const { hub, rejected, dispatcher } = setup();
    hub.state = "Reconnecting";
    const release = dispatcher.press(widget("a"), 0);
    release();
    expect(hub.calls).toEqual([]);
    expect(rejected.map((r) => r.reason)).toEqual(["disconnected"]);
  });

  it("sends no release once the connection is gone (the server let go already)", () => {
    const { hub, dispatcher } = setup();
    const release = dispatcher.press(widget("a"), 0);
    hub.state = "Disconnected";
    release();
    expect(hub.calls.map((c) => c.method)).toEqual(["PressWidget"]);
  });

  it("keeps a press that triggers a game action until its outcome, unless it was refused", async () => {
    const { hub, rejected, dispatcher, waiting } = setup();
    const lights: Widget = { ...widget("a"), action: { kind: "scAction", action: "v_lights" } } as Widget;
    dispatcher.press(widget("key"), 0);
    dispatcher.press(lights, 0);
    await flush();
    expect(waiting.take("id1")).toBeUndefined();
    expect(waiting.take("id2")).toEqual({ widget: lights, part: 0 });
    expect(waiting.take("id2")).toBeUndefined();

    const mode: Widget = { ...widget("m"), action: { kind: "sequence", steps: [{ action: "v_master_mode_set_nav", delayMs: 0 }] } } as Widget;
    dispatcher.press(mode, 0);
    await flush();
    expect(waiting.take("id3")).toEqual({ widget: mode, part: 0 });

    hub.result = { ok: false, reason: "gameNotRunning" };
    dispatcher.press(lights, 0);
    await flush();
    expect(waiting.take("id4")).toBeUndefined();
    expect(rejected.map((r) => r.reason)).toEqual(["gameNotRunning"]);
  });

  it("passes on the server's message for an invalid action", async () => {
    const { hub, rejected, dispatcher } = setup();
    hub.error = new Error(`An unexpected error occurred invoking 'PressWidget' on the server. HubException: Unknown key "nope".`);
    dispatcher.press(widget("a"), 0);
    await flush();
    expect(rejected).toEqual([{ widget: widget("a"), reason: "invalid", detail: `Unknown key "nope".` }]);
  });
});
