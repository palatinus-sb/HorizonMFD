import { HubConnectionState } from "@microsoft/signalr";
import type { InputAction, Widget } from "../layout/types";

/**
 * Where button presses go: over the viewer hub (`Press` / `Release`, docs/PLAN.md 2.7). The server
 * runs the action and its timing; the viewer only says when a finger goes down and up.
 */
export interface InputDispatcher {
  press(widget: Widget, action: InputAction): void;
  release(widget: Widget): void;
}

export const noInput: InputDispatcher = {
  press: () => undefined,
  release: () => undefined,
};

/**
 * Why a press didn't reach the game. The first four come from the server
 * (`server/src/ScDataTunnel.Core/Input/InputService.cs` → `PressRejection`); `disconnected` and
 * `invalid` are decided here.
 */
export type PressRejection = "unsupported" | "gameNotRunning" | "gameElevated" | "notFocused" | "disconnected" | "invalid";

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

/** Strips SignalR's "An unexpected error occurred invoking 'Press' on the server. HubException: " prefix. */
function serverMessage(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  const match = /HubException: (.*)$/s.exec(error.message);
  return match?.[1] ?? error.message;
}

/**
 * Sends presses over the hub. Each press gets an id, kept per widget until its release, so the
 * server can pair them up. Messages on one connection arrive in order, so a quick tap's release
 * never overtakes its press.
 */
export function createHubDispatcher(
  connection: HubLike,
  onRejected: (rejected: RejectedPress) => void,
  makeId: () => string = newPressId,
): InputDispatcher {
  const pressIds = new Map<string, string>();
  const connected = () => connection.state === HubConnectionState.Connected;

  return {
    press(widget, action) {
      if (!connected()) {
        onRejected({ widget, reason: "disconnected" });
        return;
      }
      const pressId = makeId();
      pressIds.set(widget.id, pressId);
      connection.invoke<PressResult>("Press", { pressId, action }).then(
        (result) => {
          if (!result.ok) onRejected({ widget, reason: result.reason ?? "invalid" });
        },
        (error: unknown) => {
          // The connection dropping mid-call is "disconnected"; anything else is the server refusing the action.
          onRejected(connected() ? { widget, reason: "invalid", detail: serverMessage(error) } : { widget, reason: "disconnected" });
        },
      );
    },
    release(widget) {
      const pressId = pressIds.get(widget.id);
      if (pressId === undefined) return;
      pressIds.delete(widget.id);
      // If the connection is gone the server has already let go of every key this viewer held.
      if (connected()) connection.send("Release", pressId).catch(() => undefined);
    },
  };
}
