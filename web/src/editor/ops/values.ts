import { mapStrings } from "../../layout/theme";
import { renamePlaceholders } from "../../layout/template";
import type { Layout, NamedValue, Widget } from "../../layout/types";
import { mapPage } from "./shared";
import { pageOf } from "./widgets";

// Named values (template.ts): `{name}` in a widget's texts. A layout's are shared by every widget; a
// widget's own value of the same name wins.

const ownValues = (widget: Widget): NamedValue[] | undefined => ("namedValues" in widget ? widget.namedValues : undefined);

/** The values with the one called `from` renamed to `to`. */
function withRenamedValue(values: NamedValue[] | undefined, from: string, to: string): NamedValue[] | undefined {
  return values?.map((v) => (v.name === from ? { ...v, name: to } : v));
}

/** The layout's named values (none: removed). */
export function setLayoutValues(layout: Layout, values: NamedValue[] | undefined): Layout {
  if (JSON.stringify(values ?? []) === JSON.stringify(layout.namedValues ?? [])) return layout;
  const { namedValues: _, ...rest } = layout;
  return values && values.length > 0 ? { ...rest, namedValues: values } : rest;
}

/** Renames a widget's own value, and its `{from}` placeholders in that widget's texts. */
export function renameWidgetValue(layout: Layout, widgetId: string, from: string, to: string): Layout {
  const page = pageOf(layout, widgetId);
  if (!page || from === to) return layout;
  return mapPage(layout, page.id, (pg) => ({
    ...pg,
    widgets: pg.widgets.map((w) => {
      if (w.id !== widgetId || !ownValues(w)?.some((v) => v.name === from)) return w;
      const { namedValues, ...rest } = w;
      return { ...mapStrings(rest, (s) => renamePlaceholders(s, from, to)), namedValues: withRenamedValue(namedValues, from, to) };
    }),
  }));
}

/**
 * Renames a layout value, and its `{from}` placeholders in every widget that uses it (not those with
 * a value of their own by that name, which shows theirs).
 */
export function renameLayoutValue(layout: Layout, from: string, to: string): Layout {
  if (from === to || !layout.namedValues?.some((v) => v.name === from)) return layout;
  const pages = layout.pages.map((p) => {
    const widgets = p.widgets.map((w) => {
      if (ownValues(w)?.some((v) => v.name === from)) return w;
      const { namedValues, ...rest } = w;
      const renamed = mapStrings(rest, (s) => renamePlaceholders(s, from, to));
      return renamed === rest ? w : { ...renamed, ...(namedValues ? { namedValues } : {}) };
    });
    return widgets.every((w, i) => w === p.widgets[i]) ? p : { ...p, widgets };
  });
  return { ...layout, pages, namedValues: withRenamedValue(layout.namedValues, from, to) };
}
