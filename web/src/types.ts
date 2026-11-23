// Wire types shared with the server (type-only import, nothing from Node is bundled).
export type { BufferedEvent, SectionState, Status } from "../../src/store";
import type { BufferedEvent, SectionState, Status } from "../../src/store";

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
