import type { ComponentType } from "react";
import type { ResolvedWidget } from "../../layout/states";
import type { Widget, WidgetType } from "../../layout/types";
import { PlainWidget } from "./PlainWidget";

export interface WidgetRendererProps {
  widget: Widget;
  resolved: ResolvedWidget;
  /** The finger (or mouse) is down on it. */
  pressed: boolean;
}

/**
 * The renderer for each widget type. Every type uses the plain placeholder for now; the designed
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

export function rendererFor(type: WidgetType): ComponentType<WidgetRendererProps> {
  return WIDGET_RENDERERS[type] ?? PlainWidget;
}
