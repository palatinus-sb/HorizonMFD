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
