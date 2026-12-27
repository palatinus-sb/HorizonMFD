import { HubConnectionState } from "@microsoft/signalr";
import type { Widget } from "../layout/types";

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
 * Why a press didn't reach the game. The first seven come from the server
 * (`server/src/HorizonMFD.Core/Input/InputService.cs` → `PressRejection`); `disconnected` and
 * `invalid` are decided here.
 */
export type PressRejection = "unsupported" | "gameNotRunning" | "gameElevated" | "notFocused" | "blockedKey" | "tooMany" | "unknownWidget" | "disconnected" | "invalid";

export interface RejectedPress {
  widget: Widget;
  reason: PressRejection;
  /** The server's explanation, for `invalid` (e.g. an unknown key name). */
  detail?: string;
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
 * its press.
 */
export function createHubDispatcher(
  connection: HubLike,
  layoutId: string,
  onRejected: (rejected: RejectedPress) => void,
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
      connection.invoke<PressResult>("PressWidget", { pressId, layoutId, widgetId: widget.id, part }).then(
        (result) => {
          if (!result.ok) onRejected({ widget, reason: result.reason ?? "invalid" });
        },
        (error: unknown) => {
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
