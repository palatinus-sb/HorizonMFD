import type { Layout, Page, ToggleState } from "../../layout/types";

export function mapPage(layout: Layout, pageId: string, fn: (page: Page) => Page): Layout {
  let changed = false;
  const pages = layout.pages.map((p) => {
    if (p.id !== pageId) return p;
    const next = fn(p);
    if (next !== p) changed = true;
    return next;
  });
  return changed ? { ...layout, pages } : layout;
}

/** Copies `patch` over `target`; keys set to undefined are removed, so the saved JSON stays clean. */
export function withPatch<T extends object>(target: T, patch: Partial<T>): T {
  const next = { ...target } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  return next as T;
}

/**
 * A button state (active, processing) with a change: its condition (Data tab) and its look (Look
 * tab) are set apart, so either may be set alone. Undefined once nothing is left.
 */
export function patchState(state: ToggleState | undefined, patch: Partial<ToggleState>): ToggleState | undefined {
  const next = withPatch(state ?? {}, patch);
  return Object.keys(next).length > 0 ? next : undefined;
}
