import type { PressRejection } from "../hub/InputDispatcher";
import type { Layout } from "../layout/types";
import { widgetActions } from "../widgets/registry";
import type { Status } from "../types";

/** True when any widget on any page sends keys. */
export function hasActions(layout: Layout): boolean {
  return layout.pages.some((page) => page.widgets.some((w) => widgetActions(w).length > 0));
}

/**
 * Why key presses can't reach the game right now, from the hub's status, or null when they can (or
 * when the layout sends no keys, or the game isn't running: the connection strip covers that).
 */
export function inputProblem(status: Status | null, layoutHasActions: boolean): string | null {
  if (!layoutHasActions || !status?.input || !status.game?.running) return null;
  if (!status.input.supported) return "This PC can't send key presses.";
  if (status.input.gameElevated) return "Star Citizen runs as administrator, so Windows blocks key presses. Run SC Data Tunnel as administrator too.";
  // With the focus check off, presses go to whichever window is in front: nothing to report.
  if (!status.input.gameFocused && status.input.focusCheck !== false) return "Key presses are paused: Star Citizen isn't the focused window on the PC.";
  return null;
}

/** What to tell the user when a press didn't go through. */
export function rejectionMessage(reason: PressRejection, detail?: string): string {
  switch (reason) {
    case "notFocused":
      return "Not sent: Star Citizen isn't the focused window on the PC.";
    case "gameNotRunning":
      return "Not sent: Star Citizen isn't running.";
    case "gameElevated":
      return "Not sent: Star Citizen runs as administrator. Run SC Data Tunnel as administrator too.";
    case "unsupported":
      return "Not sent: this PC can't send key presses.";
    case "disconnected":
      return "Not sent: not connected to the PC.";
    case "invalid":
      return `Not sent: ${detail ?? "the button's action is invalid"}`;
  }
}
