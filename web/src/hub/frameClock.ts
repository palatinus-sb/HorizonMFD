import type { Status } from "../types";

/**
 * When frames last arrived, on this device's clock. The server's `lastFrameAt` is the PC's time,
 * and a phone's clock can be seconds off from it, so "now − lastFrameAt" would say the data is
 * old while it is arriving ten times a second. Instead, note when `framesReceived` last changed.
 */
export interface FrameClock {
  /** The last `framesReceived` seen; null before the first status. */
  frames: number | null;
  /** Epoch ms (this device) when it last changed; null when it hasn't changed since watching began. */
  seenAt: number | null;
  /** Epoch ms (this device) when watching began, the reference until frames are seen. */
  since: number;
}

export function startFrameClock(now: number): FrameClock {
  return { frames: null, seenAt: null, since: now };
}

/** Takes a status from the PC. Any change of the count counts, so a restarted app (lower count) does too. */
export function noteStatus(clock: FrameClock, status: Status | null, now: number): FrameClock {
  if (!status) return clock;
  if (clock.frames === null) return { ...clock, frames: status.framesReceived };
  if (status.framesReceived === clock.frames) return clock;
  return { ...clock, frames: status.framesReceived, seenAt: now };
}

/** ms since frames last arrived (or since watching began, when none have yet). */
export function frameAge(clock: FrameClock, now: number): number {
  return now - (clock.seenAt ?? clock.since);
}
