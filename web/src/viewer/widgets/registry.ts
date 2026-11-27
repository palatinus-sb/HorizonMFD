import type { ComponentType } from "react";
import { buttonLook } from "../../layout/looks";
import type { ResolvedWidget } from "../../layout/states";
import type { Widget, WidgetType } from "../../layout/types";
import { PlainWidget } from "./PlainWidget";
import { TouchButton } from "./TouchButton";

export interface WidgetRendererProps {
  widget: Widget;
  resolved: ResolvedWidget;
  /** The finger (or mouse) is down on it. */
  pressed: boolean;
}

/**
 * The renderer for each widget type. Most types use the plain placeholder for now; the designed
 * looks plug in here without the viewer changing. Placement, state hooks (`data-*`) and presses
 * are handled around the renderer, in ViewerGrid.
 */
export const WIDGET_RENDERERS: Record<WidgetType, ComponentType<WidgetRendererProps>> = {
  button: PlainWidget,
  toggle: PlainWidget,
  indicator: PlainWidget,
  bar: PlainWidget,
  gauge: PlainWidget,
  readout: PlainWidget,
  label: PlainWidget,
};

/** The renderer for a widget: its look (buttons and toggles, layout/looks.ts), else its type's. */
export function rendererFor(widget: Pick<Widget, "type" | "display">): ComponentType<WidgetRendererProps> {
  if (buttonLook(widget) === "touch") return TouchButton;
  return WIDGET_RENDERERS[widget.type] ?? PlainWidget;
}
