import styled from "@emotion/styled";
import { EyeInvisibleOutlined } from "@ant-design/icons";
import type { Widget } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { cellStyle, GroupFrame, WidgetCell, type SquareCells } from "../viewer/gridParts";
import type { ResolveOptions } from "../widgets/kind";
import { kindOf, resolveWidget, widgetName } from "../widgets/registry";
import type { Handle } from "./geometry";

// What EditorCanvas draws with: the viewer's grid parts (viewer/gridParts.tsx) with a selection,
// resize handles and the outline of where a drag goes.

export const Stage = styled.div`
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--theme-background);
  user-select: none;
  -webkit-user-select: none;

  /* Nothing selected: the layout is what the side panel edits (modes.ts). */
  &[data-mode="layout"]::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 4;
    box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--mode-color) 45%, transparent);
    pointer-events: none;
  }
`;

const EditCell = styled(WidgetCell)`
  cursor: grab;
  touch-action: none;

  &[data-selected="true"] {
    z-index: 1;
    outline: 2px solid var(--mode-color, var(--ant-color-primary));
    outline-offset: 2px;
  }
  /* Not what the side panel edits (a widget or a group is selected): stepped back a little. */
  &[data-dim="true"] {
    opacity: 0.55;
  }
  &[data-dim="true"][data-inert="true"] {
    opacity: 0.2;
  }
  &[data-dragging="true"] {
    opacity: 0.35;
  }
  /* Hidden in the viewer right now (hiddenWhen): only its contents fade, not the badge or the handles. */
  &[data-hidden="true"] > :not([data-hidden-badge], [data-handle]) {
    opacity: 0.25;
  }
`;

/** On a widget the viewer hides right now. */
const HiddenBadge = styled.span`
  position: absolute;
  z-index: 1;
  top: 4px;
  right: 4px;
  display: flex;
  padding: 3px;
  border: 1px solid var(--ant-color-border);
  border-radius: var(--ant-border-radius-sm);
  background: var(--ant-color-bg-container);
  color: var(--ant-color-warning);
  font-size: 12px;
`;

export const EditGroup = styled(GroupFrame)`
  &[data-selected="true"] {
    outline: 2px solid var(--mode-color, var(--ant-color-primary));
    outline-offset: 1px;
  }
  &[data-dragging="true"] {
    opacity: 0.35;
  }
`;

/**
 * Over the widgets, so a selected group's handles can be grabbed; only the handles take pointers.
 * Placed like the frame (frameStyle), so the handles sit on its corners and edges.
 */
export const GroupOutline = styled.div`
  position: relative;
  pointer-events: none;
`;

export const HandleDot = styled.span`
  position: absolute;
  z-index: 2;
  width: 10px;
  height: 10px;
  margin: -5px 0 0 -5px;
  border: 1px solid var(--ant-color-bg-layout);
  border-radius: 2px;
  background: var(--mode-color, var(--ant-color-primary));
  touch-action: none;
  pointer-events: auto;
`;

export const Ghost = styled.div`
  z-index: 3;
  border: 2px dashed var(--ant-color-success);
  border-radius: 6px;
  background: rgba(61, 214, 140, 0.12);
  pointer-events: none;

  &[data-ok="false"] {
    border-color: var(--ant-color-error);
    background: rgba(248, 81, 73, 0.14);
  }
  &[data-kind="group"] {
    border-radius: 8px;
  }
`;

/** The eight resize handles: where on the widget (in %) and which edges each one moves. */
export const HANDLES: Array<{ key: string; left: number; top: number; handle: Handle; cursor: string }> = [
  { key: "nw", left: 0, top: 0, handle: { dx: -1, dy: -1 }, cursor: "nwse-resize" },
  { key: "n", left: 50, top: 0, handle: { dx: 0, dy: -1 }, cursor: "ns-resize" },
  { key: "ne", left: 100, top: 0, handle: { dx: 1, dy: -1 }, cursor: "nesw-resize" },
  { key: "e", left: 100, top: 50, handle: { dx: 1, dy: 0 }, cursor: "ew-resize" },
  { key: "se", left: 100, top: 100, handle: { dx: 1, dy: 1 }, cursor: "nwse-resize" },
  { key: "s", left: 50, top: 100, handle: { dx: 0, dy: 1 }, cursor: "ns-resize" },
  { key: "sw", left: 0, top: 100, handle: { dx: -1, dy: 1 }, cursor: "nesw-resize" },
  { key: "w", left: 0, top: 50, handle: { dx: -1, dy: 0 }, cursor: "ew-resize" },
];

interface CellProps {
  widget: Widget;
  ctx: ValueContext;
  options: ResolveOptions;
  selected: boolean;
  /** Not part of what is being edited: dimmed. */
  dim: boolean;
  handles: boolean;
  dragging: boolean;
  /** The viewer hides it right now (hiddenWhen). */
  hidden: boolean;
  square: SquareCells | null;
}

/** Works out the widget itself, so an error in that stays inside its boundary too. */
export function EditorWidget({ widget, ctx, options, selected, dim, handles, dragging, hidden, square }: CellProps) {
  const resolved = resolveWidget(widget, ctx, options);
  const Renderer = kindOf(widget).Renderer;
  return (
    <EditCell
      data-widget-id={widget.id}
      data-widget-kind={widget.kind}
      data-kind={widget.kind}
      data-state={resolved.state}
      data-inert={resolved.inert || undefined}
      data-animation={resolved.animation}
      data-selected={selected}
      data-dim={dim || undefined}
      data-dragging={dragging || undefined}
      data-hidden={hidden || undefined}
      style={cellStyle(widget, resolved, square)}
      aria-label={`${kindOf(widget).label} ${widgetName(widget)}${hidden ? " (hidden now)" : ""}`}
      aria-selected={selected}
      role="option"
    >
      <Renderer widget={widget} resolved={resolved} pressed={false} />
      {hidden && (
        <HiddenBadge data-hidden-badge title="Hidden now in the viewer">
          <EyeInvisibleOutlined />
        </HiddenBadge>
      )}
      {handles &&
        HANDLES.map((h) => <HandleDot key={h.key} data-handle={h.key} style={{ left: `${h.left}%`, top: `${h.top}%`, cursor: h.cursor }} aria-hidden />)}
    </EditCell>
  );
}
