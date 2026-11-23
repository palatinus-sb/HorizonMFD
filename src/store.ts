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

export interface StoreChange {
  /** Sections whose data changed (excluding events). */
  sections: string[];
  /** Events added by this change. */
  events: BufferedEvent[];
}

export type ChangeListener = (change: StoreChange) => void;

/**
 * Normalises the events section to a list of events. Handles a plain repeated field, a wrapper
 * message such as `EventsFrame { repeated GameEvent events }`, or a single event message.
 */
function toEventList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    const fields = Object.values(value);
    if (fields.length === 1 && Array.isArray(fields[0])) return fields[0];
  }
  return [value];
}

/** Field name of the response section that carries transient events. */
export const EVENTS_SECTION = "events";

/**
 * Holds the most recent value of every telemetry section. Sections absent from a
 * frame keep their previous value; events are accumulated in a ring buffer.
 */
export class TelemetryStore {
  private readonly sections = new Map<string, SectionState>();
  private readonly events: BufferedEvent[] = [];
  private readonly listeners = new Set<ChangeListener>();
  private nextSeq = 1;
  readonly status: Status;

  constructor(
    readonly sectionNames: readonly string[],
    grpcAddress: string,
    private readonly eventsBufferSize: number,
  ) {
    for (const name of sectionNames) {
      this.sections.set(name, { data: null, updatedAt: null });
    }
    this.status = {
      connected: false,
      grpcAddress,
      lastFrameAt: null,
      framesReceived: 0,
      connectedSince: null,
      lastError: null,
    };
  }

  ingest(frame: Record<string, unknown>): void {
    const now = new Date().toISOString();
    this.status.framesReceived++;
    this.status.lastFrameAt = now;
    if (!this.status.connected) {
      this.status.connected = true;
      this.status.connectedSince = now;
      this.status.lastError = null;
    }

    const change: StoreChange = { sections: [], events: [] };
    for (const [name, value] of Object.entries(frame)) {
      if (value === undefined || value === null) continue;

      if (name === EVENTS_SECTION) {
        change.events = this.pushEvents(value, now);
        continue;
      }
      // Unknown fields (shouldn't happen) are still stored so nothing is lost.
      this.sections.set(name, { data: value, updatedAt: now });
      change.sections.push(name);
    }
    this.emit(change);
  }

  private pushEvents(value: unknown, receivedAt: string): BufferedEvent[] {
    const list = toEventList(value);
    const added = list.map((event) => ({ seq: this.nextSeq++, receivedAt, event }));
    if (added.length === 0) return added;
    this.events.push(...added);
    const overflow = this.events.length - this.eventsBufferSize;
    if (overflow > 0) this.events.splice(0, overflow);
    this.sections.set(EVENTS_SECTION, { data: value, updatedAt: receivedAt });
    return added;
  }

  markDisconnected(error?: string): void {
    this.status.connected = false;
    this.status.connectedSince = null;
    if (error) this.status.lastError = error;
    this.emit({ sections: [], events: [] });
  }

  /** Subscribes to changes; returns an unsubscribe function. */
  onChange(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(change: StoreChange): void {
    for (const listener of this.listeners) {
      try {
        listener(change);
      } catch (err) {
        console.error("[store] listener failed:", err);
      }
    }
  }

  getSection(name: string): SectionState | undefined {
    return this.sections.get(name);
  }

  getAllSections(): Record<string, SectionState> {
    return Object.fromEntries(this.sections);
  }

  getEvents(sinceMs?: number): BufferedEvent[] {
    if (sinceMs === undefined) return [...this.events];
    return this.events.filter((e) => Date.parse(e.receivedAt) > sinceMs);
  }
}
