import { evaluate } from "./conditions";
import type { Cell, Group, Widget } from "./types";
import type { ValueContext } from "./values";

/** Whether `inner` lies fully inside `outer`. */
export function contains(outer: Cell, inner: Cell): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

/** The widgets in a group: membership is by position, never stored. */
export function widgetsInGroup(group: Group, widgets: Widget[]): Widget[] {
  return widgets.filter((w) => contains(group.position, w.position));
}

/** The group a widget belongs to (groups don't overlap, so there is at most one). */
export function groupOf(widget: Widget, groups: Group[]): Group | undefined {
  return groups.find((g) => contains(g.position, widget.position));
}

export function isGroupDisabled(group: Group, ctx: ValueContext): boolean {
  return group.disabledWhen !== undefined && evaluate(group.disabledWhen, ctx);
}

/** Whether the widget is dimmed right now: by its own condition (dimmedWhen) or its group's. */
export function isWidgetDimmed(widget: Widget, groups: Group[], ctx: ValueContext): boolean {
  if (widget.dimmedWhen !== undefined && evaluate(widget.dimmedWhen, ctx)) return true;
  const group = groupOf(widget, groups);
  return group !== undefined && isGroupDisabled(group, ctx);
}
