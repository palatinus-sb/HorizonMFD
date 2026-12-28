import type { PressRejection } from "../hub/InputDispatcher";
import { pressesKeys } from "../layout/gameAction";
import type { Layout } from "../layout/types";
import { widgetActions } from "../widgets/registry";
import type { Status } from "../types";

/** True when any widget on any page presses keys. Game actions don't need the game's focus or its rights. */
export function hasKeyActions(layout: Layout): boolean {
  return layout.pages.some((page) => page.widgets.some((w) => widgetActions(w).some(pressesKeys)));
}

/**
 * Why key presses can't reach the game right now, from the hub's status, or null when they can (or
 * when the layout sends no keys, or the game isn't running: the connection strip covers that).
 * Focus isn't one: the toolbar shows it all the time (focusState).
 */
export function inputProblem(status: Status | null, layoutHasActions: boolean): string | null {
  if (!layoutHasActions || !status?.input || !status.game?.running) return null;
  if (!status.input.supported) return "This PC can't send key presses.";
  if (status.input.gameElevated) return "Star Citizen runs as administrator, so Windows blocks key presses. Run HorizonMFD as administrator too.";
  return null;
}

/**
 * Whether Star Citizen has the PC's focus, for the toolbar's indicator: null when it doesn't matter,
 * i.e. the focus check is off (presses go to whichever window is in front), the layout sends no keys,
 * the game isn't running, or presses can't be sent anyway (inputProblem says why).
 */
export function focusState(status: Status | null, layoutHasActions: boolean): "focused" | "unfocused" | null {
  if (!layoutHasActions || !status?.input || !status.game?.running) return null;
  if (status.input.focusCheck === false || !status.input.supported || status.input.gameElevated) return null;
  return status.input.gameFocused ? "focused" : "unfocused";
}

/** What to tell the user when a press didn't go through. */
export function rejectionMessage(reason: PressRejection, detail?: string): string {
  switch (reason) {
    case "notFocused":
      return "Not sent: Star Citizen isn't the focused window on the PC.";
    case "gameNotRunning":
      return "Not sent: Star Citizen isn't running.";
    case "gameElevated":
      return "Not sent: Star Citizen runs as administrator. Run HorizonMFD as administrator too.";
    case "unsupported":
      return "Not sent: this PC can't send key presses.";
    case "blockedKey":
      return "Not sent: this key acts on Windows, not the game. To send it anyway, turn off “Block system keys” in the settings on the PC.";
    case "tooMany":
      return "Not sent: too many buttons are held or still running. Let go and try again.";
    case "unknownWidget":
      return "Not sent: the saved layout doesn't have this button any more. Reload the page.";
    case "actionsOff":
      return "Not sent: Star Citizen doesn't allow game actions. Turn them on on the PC's Game setup page, then restart the game.";
    case "actionsUnsupported":
      return "Not sent: this Star Citizen version can't be sent game actions. Use a key for this button.";
    case "unknownAction":
      return "Not sent: this Star Citizen version doesn't have the button's action.";
    case "actionUnavailable":
      return "Not possible right now: Star Citizen doesn't take this action where you are, e.g. outside a pilot seat.";
    case "rateLimited":
      return "Not sent: too soon after the last press.";
    case "notConnected":
      return "Not sent: Star Citizen's telemetry isn't connected yet.";
    case "actionFailed":
      return `Star Citizen didn't do it${detail ? `: ${detail}` : "."}`;
    case "notHeld":
      return "Not sent: keep holding the button to confirm.";
    case "disconnected":
      return "Not sent: not connected to the PC.";
    case "invalid":
      return `Not sent: ${detail ?? "the button's action is invalid"}`;
  }
}
