import type { ComponentType } from "react";
import type { Widget, WidgetOwn } from "../../layout/types";
import type { ValueContext } from "../../layout/values";

// What a widget kind's settings form provides: one file per kind in this folder, listed in registry.ts.
// How the kind looks and works is in widgets/, which never imports from here.

export interface EditorProps<W extends Widget> {
  widget: W;
  ctx: ValueContext;
  theme?: Record<string, string>;
  /** `field` names what changed, so quick changes to one field are one undo step. */
  onPatch: (patch: Partial<WidgetOwn<W>>, field: string) => void;
}

export interface KindForm<W extends Widget> {
  /** The Look tab: what it shows and how (text, icon, colors, shape, each state's look). */
  Look: ComponentType<EditorProps<W>>;
  /** The Data tab: values, formats, ranges, every condition and timing. */
  Data: ComponentType<EditorProps<W>>;
  /** The Action tab, for widgets with several actions. */
  Action?: ComponentType<EditorProps<W>>;
}
