import type { SectionState } from "../types";
import type { NamedValue, ValueRef } from "./types";

/** What a widget can read: the latest sections, and this device's time (pending presses). */
export interface ValueContext {
  sections: Record<string, SectionState | null | undefined>;
  /** Epoch ms, this device's clock. */
  now: number;
  /** Named values the texts can show as `{name}`: the layout's, with the widget's own over them (withWidgetValues). */
  values?: readonly NamedValue[];
}

export interface ReadValue {
  /** Undefined when missing. */
  value: unknown;
  /** No value at the path. */
  missing: boolean;
}

/** What a path can say after a list instead of an index: its first and last item, and how many it has. */
export const LIST_WORDS = ["first", "last", "length"] as const;

function fromList(list: unknown[], segment: string): unknown {
  if (segment === "first") return list[0];
  if (segment === "last") return list.at(-1);
  if (segment === "length") return list.length;
  const index = Number(segment);
  return Number.isInteger(index) ? list.at(index) : undefined;
}

/** Walks a dot path; after a list, a number is an index and LIST_WORDS name its ends and length. */
export function getPath(data: unknown, path: string): unknown {
  if (path === "") return data;
  let current: unknown = data;
  for (const segment of path.split(".")) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      current = fromList(current, segment);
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

/**
 * Reads a telemetry value: the latest one received, however old. A ref's `maxAge` is not applied
 * for now: widgets don't judge staleness, the page shows when data stops coming (ViewerPage).
 */
export function readValue(ctx: ValueContext, ref: ValueRef): ReadValue {
  const value = getPath(ctx.sections[ref.section]?.data, ref.path);
  return value === undefined || value === null ? { value: undefined, missing: true } : { value, missing: false };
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
