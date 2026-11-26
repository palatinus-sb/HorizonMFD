import type { ReactNode } from "react";
import { frameAge, type FrameClock } from "../hub/frameClock";
import type { HubState } from "../hub/HubProvider";
import type { Status } from "../types";

/** No frame for this long (on this device's clock) while connected: the page says data has stopped. */
export const NO_DATA_AFTER_MS = 5000;

export interface Problem {
  tone: "error" | "warn" | "info";
  text: ReactNode;
}

/**
 * The connection problem to show on top of a page, most basic first: PC unreachable, game not
 * connected, no data. Widgets themselves never judge staleness; this is the one place it shows.
 */
export function connectionProblem(hubState: HubState, status: Status | null, frames: FrameClock, now: number): Problem | null {
  if (hubState === "unpaired") {
    return {
      tone: "error",
      text: (
        <>
          This device is not paired with the PC (any more). <a href="/pair">Pair it</a>
        </>
      ),
    };
  }
  if (hubState !== "open") return { tone: "error", text: "Can't reach the PC. Reconnecting…" };
  if (!status) return null;
  if (!status.connected) return { tone: "warn", text: "Star Citizen is not connected. Check the setup page on the PC." };
  if (!status.lastFrameAt) return { tone: "info", text: "Connected to the game, waiting for data (it starts after spawning)." };
  const age = frameAge(frames, now);
  if (age > NO_DATA_AFTER_MS) return { tone: "info", text: `No data from the game for ${Math.round(age / 1000)} s; showing the last values.` };
  return null;
}
