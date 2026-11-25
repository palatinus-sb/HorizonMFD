import type { SectionState } from "../types";
import type { ValueContext } from "./values";

export const NOW = Date.parse("2026-11-25T12:00:00.000Z");

/** A context whose sections were all updated `ageMs` before {@link NOW}. Test helper. */
export function ctxWith(sections: Record<string, unknown>, ageMs = 0, now = NOW): ValueContext {
  const updatedAt = new Date(now - ageMs).toISOString();
  const states: Record<string, SectionState> = {};
  for (const [name, data] of Object.entries(sections)) states[name] = { data, updatedAt };
  return { sections: states, now };
}
