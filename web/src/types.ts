// Wire types of the server's JSON responses.
export interface SectionState {
  data: unknown;
  updatedAt: string | null;
}

export interface BufferedEvent {
  /** Monotonic sequence number, unique per process. */
  seq: number;
  receivedAt: string;
  event: unknown;
}

export interface Status {
  connected: boolean;
  grpcAddress: string;
  lastFrameAt: string | null;
  framesReceived: number;
  connectedSince: string | null;
  lastError: string | null;
  /** Only the fields the pages use; the server sends more (see `/status`). */
  game?: { running: boolean };
  /** Whether key presses can reach the game (docs/PLAN.md 2.7). */
  input?: InputStatus;
}

export interface InputStatus {
  supported: boolean;
  gameFocused: boolean;
  /** The game runs as administrator and the app doesn't, so Windows blocks the presses. */
  gameElevated: boolean;
  /** False when the user turned the focus check off (`sendWhenNotFocused`). Missing from older apps: on. */
  focusCheck?: boolean;
}

export interface SnapshotMessage {
  status: Status;
  sections: Record<string, SectionState>;
  events: BufferedEvent[];
}

export interface UpdateMessage {
  status: Status;
  sections: Record<string, SectionState>;
  events: BufferedEvent[];
}
