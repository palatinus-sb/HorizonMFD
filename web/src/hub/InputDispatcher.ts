import { HubConnectionState } from "@microsoft/signalr";
import { gameActionsOf } from "../layout/gameAction";
import type { Widget } from "../layout/types";
import { actionOf } from "../widgets/registry";

/**
 * Where button presses go: over the viewer hub (`PressWidget` / `Release`). The viewer only says
 * which button a finger goes down on, and when it goes up; the server looks up the button's action in
 * the saved layout and runs it.
 */
export interface InputDispatcher {
  /** Starts a press of the widget's `part` (a rocker's switch; 0 for the others). The function it returns releases that press, whichever dispatcher is current by then. */
  press(widget: Widget, part: number): ReleasePress;
}

/** Lets go of one press. Only the first call does anything. */
export type ReleasePress = () => void;

const nothingToRelease: ReleasePress = () => undefined;

export const noInput: InputDispatcher = {
  press: () => nothingToRelease,
};

/**
 * Why a press didn't reach the game. They come from the server
 * (`server/src/HorizonMFD.Core/Input/InputService.cs` → `PressRejection`), but for `disconnected` and
 * `invalid`, which are decided here.
 */
export type PressRejection =
  | "unsupported"
  | "gameNotRunning"
  | "gameElevated"
  | "notFocused"
  | "blockedKey"
  | "tooMany"
  | "unknownWidget"
  // Game actions only:
  | "actionsOff"
  | "actionsUnsupported"
  | "unknownAction"
  | "actionUnavailable"
  | "rateLimited"
  | "notConnected"
  | "actionFailed"
  | "notHeld"
  | "disconnected"
  | "invalid";

export interface RejectedPress {
  widget: Widget;
  reason: PressRejection;
  /** The server's explanation, for `invalid` (e.g. an unknown key name), or the game's. */
  detail?: string;
}

/**
 * The hub's `pressResult`: what became of a press that triggers a game action. The game answers after
 * the press itself has returned.
 */
export interface PressOutcome {
  pressId: string;
  ok: boolean;
  reason?: PressRejection | null;
  detail?: string | null;
  /** Nothing was sent yet: a second tap within this time (ms) sends it. */
  armedMs?: number | null;
}

/** A press whose outcome is still to come. */
export interface WaitingPress {
  widget: Widget;
  part: number;
}

/** More than one viewer can have running: older ones were lost with their connection. */
const MAX_WAITING = 64;

/** The presses waiting for their outcome. Kept by the viewer, as dispatchers come and go. */
export class WaitingPresses {
  readonly #byId = new Map<string, WaitingPress>();

  add(pressId: string, press: WaitingPress) {
    this.#byId.set(pressId, press);
    if (this.#byId.size > MAX_WAITING) this.#byId.delete(this.#byId.keys().next().value!);
  }

  /** The press an outcome is for, which is over with it. Undefined for one that isn't this viewer's. */
  take(pressId: string): WaitingPress | undefined {
    const press = this.#byId.get(pressId);
    this.#byId.delete(pressId);
    return press;
  }
}

interface PressResult {
  ok: boolean;
  reason?: PressRejection | null;
}

/** The part of a SignalR `HubConnection` the dispatcher uses. */
export interface HubLike {
  readonly state: HubConnectionState | `${HubConnectionState}`;
  invoke<T>(method: string, ...args: unknown[]): Promise<T>;
  send(method: string, ...args: unknown[]): Promise<void>;
}

let counter = 0;

/** `crypto.randomUUID` needs a secure context, which a plain `http://` LAN address isn't. */
export function newPressId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" && globalThis.isSecureContext) return crypto.randomUUID();
  counter = (counter + 1) % 1_000_000;
  return `${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Strips SignalR's "An unexpected error occurred invoking 'PressWidget' on the server. HubException: " prefix. */
function serverMessage(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  const match = /HubException: (.*)$/s.exec(error.message);
  return match?.[1] ?? error.message;
}

/**
 * Sends presses over the hub. Each press gets an id, which its release function keeps, so the server
 * can pair them up. The release doesn't go through the dispatcher: the viewer may make a new one
 * while a finger is still down (it's rebuilt when its callbacks change), and that one doesn't know
 * the press. Messages on one connection arrive in order, so a quick tap's release never overtakes
 * its press. A press that triggers a game action is put in `waiting` until its `pressResult` comes.
 * `isOn`: whether the button's function is on, sent along for one that then triggers another action.
 */
export function createHubDispatcher(
  connection: HubLike,
  layoutId: string,
  onRejected: (rejected: RejectedPress) => void,
  waiting: WaitingPresses,
  isOn: (widget: Widget, part: number) => boolean,
  makeId: () => string = newPressId,
): InputDispatcher {
  const connected = () => connection.state === HubConnectionState.Connected;

  return {
    press(widget, part) {
      if (!connected()) {
        onRejected({ widget, reason: "disconnected" });
        return nothingToRelease;
      }
      const pressId = makeId();
      // Before sending: the outcome can come before the answer to the press.
      const action = actionOf(widget, part);
      if (gameActionsOf(action).length > 0) waiting.add(pressId, { widget, part });
      const state = action?.kind === "scAction" && action.offAction !== undefined ? { on: isOn(widget, part) } : {};
      connection.invoke<PressResult>("PressWidget", { pressId, layoutId, widgetId: widget.id, part, ...state }).then(
        (result) => {
          if (result.ok) return;
          waiting.take(pressId);
          onRejected({ widget, reason: result.reason ?? "invalid" });
        },
        (error: unknown) => {
          waiting.take(pressId);
          // The connection dropping mid-call is "disconnected"; anything else is the server refusing the action.
          onRejected(connected() ? { widget, reason: "invalid", detail: serverMessage(error) } : { widget, reason: "disconnected" });
        },
      );
      let released = false;
      return () => {
        if (released) return;
        released = true;
        // If the connection is gone the server has already let go of every key this viewer held.
        if (connected()) connection.send("Release", pressId).catch(() => undefined);
      };
    },
  };
}
