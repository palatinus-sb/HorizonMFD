import { uniqueId } from "../../layout/fit";
import type { Condition, Layout, Page } from "../../layout/types";
import { mapPage, withPatch } from "./shared";

export function addPage(layout: Layout, name?: string): { layout: Layout; pageId: string } {
  const ids = layout.pages.map((p) => p.id);
  const pageId = uniqueId(`page-${layout.pages.length + 1}`, ids);
  const page: Page = { id: pageId, name: name?.trim() || `Page ${layout.pages.length + 1}`, groups: [], widgets: [] };
  return { layout: { ...layout, pages: [...layout.pages, page] }, pageId };
}

export function renamePage(layout: Layout, pageId: string, name: string): Layout {
  const trimmed = name.trim();
  if (!trimmed) return layout;
  return mapPage(layout, pageId, (p) => (p.name === trimmed ? p : { ...p, name: trimmed }));
}

/** Sets (or, with undefined, removes) the condition that switches the viewer to a page. */
export function setPageShowWhen(layout: Layout, pageId: string, showWhen: Condition | undefined): Layout {
  return mapPage(layout, pageId, (p) => (p.showWhen === showWhen ? p : withPatch(p, { showWhen })));
}

/** Moves a page one place left (-1) or right (1). */
export function movePage(layout: Layout, pageId: string, direction: -1 | 1): Layout {
  const index = layout.pages.findIndex((p) => p.id === pageId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= layout.pages.length) return layout;
  const pages = [...layout.pages];
  [pages[index], pages[target]] = [pages[target], pages[index]];
  return { ...layout, pages };
}

/** Deletes a page and its widgets. Never the last one: a layout always has a page. */
export function deletePage(layout: Layout, pageId: string): Layout {
  if (layout.pages.length <= 1 || !layout.pages.some((p) => p.id === pageId)) return layout;
  return { ...layout, pages: layout.pages.filter((p) => p.id !== pageId) };
}
