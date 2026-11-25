import type { SectionState } from "../types";
import type { ValueRef } from "./types";

/** What a widget can read: the latest sections and the time to judge staleness against. */
export interface ValueContext {
  sections: Record<string, SectionState | null | undefined>;
  /** Epoch ms. */
  now: number;
}

export interface ReadValue {
  /** Undefined when missing or stale. */
  value: unknown;
  /** The section is older than the ref's maxAge (or was never received while a maxAge is set). */
  stale: boolean;
  /** No value at the path. */
  missing: boolean;
}

/** Walks a dot path; numeric segments index arrays. */
export function getPath(data: unknown, path: string): unknown {
  if (path === "") return data;
  let current: unknown = data;
  for (const segment of path.split(".")) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      const index = Number(segment);
      current = Number.isInteger(index) ? current.at(index) : undefined;
    } else if (typeof current === "object") {
      current = Object.prototype.hasOwnProperty.call(current, segment)
        ? (current as Record<string, unknown>)[segment]
        : undefined;
    } else {
      return undefined;
    }
  }
  return current;
}

/** Reads a telemetry value, applying the ref's maxAge against the section's updatedAt. */
export function readValue(ctx: ValueContext, ref: ValueRef): ReadValue {
  const section = ctx.sections[ref.section];
  const updatedAt = section?.updatedAt ? Date.parse(section.updatedAt) : NaN;
  const stale = ref.maxAge !== undefined && (Number.isNaN(updatedAt) || ctx.now - updatedAt > ref.maxAge);
  if (stale) return { value: undefined, stale: true, missing: false };
  const value = getPath(section?.data, ref.path);
  return value === undefined || value === null
    ? { value: undefined, stale: false, missing: true }
    : { value, stale: false, missing: false };
}

/** A number from a telemetry value: numbers, numeric strings (int64 may come as a string) and booleans. */
export function toNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}
