import styled from "@emotion/styled";
import { Fragment, useCallback, type DragEvent, type MouseEvent } from "react";
import type { WidgetType } from "../layout/types";

/** Drag data from the palette: the type is in the format name, since drag-over can only read formats. */
export const DRAG_PREFIX = "application/x-sc-widget-";

export function draggedType(types: readonly string[]): WidgetType | null {
  const format = types.find((t) => t.startsWith(DRAG_PREFIX));
  return format ? (format.slice(DRAG_PREFIX.length) as WidgetType) : null;
}

const GROUPS: Array<{ title: string; items: Array<{ type: WidgetType; label: string; hint: string }> }> = [
  {
    title: "Controls",
    items: [
      { type: "button", label: "Button", hint: "Presses a key" },
      { type: "toggle", label: "Toggle", hint: "A button that shows an in-game state" },
    ],
  },
  {
    title: "Displays",
    items: [
      { type: "indicator", label: "Indicator", hint: "A lamp: on, off or blinking" },
      { type: "bar", label: "Bar", hint: "A value as a fill" },
      { type: "gauge", label: "Gauge", hint: "A value on a dial" },
      { type: "readout", label: "Readout", hint: "A label and a number" },
      { type: "label", label: "Label", hint: "Static text" },
    ],
  },
];

const Nav = styled.nav`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
  overflow-y: auto;
  padding: 10px;
  border-right: 1px solid #1c2128;
  background: #0f1216;

  & > h3 {
    margin: 8px 0 2px;
    color: #9aa5b1;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  & > h3:first-of-type {
    margin-top: 0;
  }
`;

const Item = styled.button`
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 7px 9px;
  border: 1px solid #2a313b;
  border-radius: 6px;
  background: #12161c;
  color: #e6edf3;
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: grab;

  &:hover:not(:disabled) {
    border-color: #58a6ff;
  }
  &:disabled {
    opacity: 0.45;
    cursor: default;
  }
  & > small {
    color: #7d8590;
    font-size: 11px;
  }
`;

interface Props {
  onAdd: (type: WidgetType) => void;
  disabled?: boolean;
}

/** The widget types: click one to put it in the first free spot, or drag it onto a cell. */
export function Palette({ onAdd, disabled }: Props) {
  const click = useCallback((e: MouseEvent<HTMLButtonElement>) => onAdd(e.currentTarget.dataset.type as WidgetType), [onAdd]);
  const dragStart = useCallback((e: DragEvent<HTMLButtonElement>) => {
    const type = e.currentTarget.dataset.type!;
    e.dataTransfer.setData(DRAG_PREFIX + type, type);
    e.dataTransfer.effectAllowed = "copy";
  }, []);

  return (
    <Nav aria-label="Add a widget">
      {GROUPS.map((group) => (
        <Fragment key={group.title}>
          <h3>{group.title}</h3>
          {group.items.map((item) => (
            <Item key={item.type} type="button" data-type={item.type} draggable={!disabled} onClick={click} onDragStart={dragStart} disabled={disabled} title={`${item.hint}. Click to add, or drag onto the grid.`}>
              {item.label}
              <small>{item.hint}</small>
            </Item>
          ))}
        </Fragment>
      ))}
    </Nav>
  );
}
