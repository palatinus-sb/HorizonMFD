import { evaluate } from "./conditions";
import type { Page } from "./types";
import type { ValueContext } from "./values";

// Switching the viewer's page from telemetry: each page may have a `showWhen` condition, and the viewer
// goes to it when that condition turns true (not while it stays true, so the page can still be left by hand).

/** The ids of the pages whose `showWhen` matches now. */
export function matchingPages(pages: readonly Page[], ctx: ValueContext): Set<string> {
  return new Set(pages.filter((p) => p.showWhen !== undefined && evaluate(p.showWhen, ctx)).map((p) => p.id));
}

/**
 * The page to switch to: the first one (in page order) that matches now but didn't `before`. With
 * `before` null (nothing evaluated yet), every match is new.
 */
export function pageToSwitchTo(pages: readonly Page[], before: ReadonlySet<string> | null, now: ReadonlySet<string>): string | undefined {
  return pages.find((p) => now.has(p.id) && !before?.has(p.id))?.id;
}
