import styled from "@emotion/styled";
import { AppstoreAddOutlined } from "@ant-design/icons";
import { CONTROL_BORDER } from "../ui/theme";
import { Fragment, type DragEvent, type MouseEvent } from "react";
import type { WidgetKind } from "../layout/types";
import { hasVariants, isKind, KIND_GROUPS, KINDS } from "../widgets/registry";

/** Drag data from the palette: the kind is in the format name, since drag-over can only read formats. */
export const DRAG_PREFIX = "application/x-sc-widget-";

/** The kind being dragged from the palette, if any. Drag formats come lowercased, as are the kinds. */
export function draggedKind(types: readonly string[]): WidgetKind | null {
  const format = types.find((t) => t.startsWith(DRAG_PREFIX));
  const kind = format?.slice(DRAG_PREFIX.length);
  return isKind(kind) ? kind : null;
}

/** Drag data for a new group from the palette. */
export const GROUP_DRAG = "application/x-sc-group";

/** Whether a group is being dragged from the palette. */
export function draggedGroup(types: readonly string[]): boolean {
  return types.includes(GROUP_DRAG);
}

const GROUPS = KIND_GROUPS.map(({ group, title }) => ({ title, items: Object.values(KINDS).filter((k) => k.group === group) }));

const Nav = styled.nav`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
  overflow-y: auto;
  padding: 10px;
  border-right: 1px solid var(--ant-color-border);
  background: var(--ant-color-bg-container);

  & > h3 {
    margin: 8px 0 2px;
    color: var(--ant-color-text-secondary);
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
  border: ${CONTROL_BORDER}px solid var(--ant-color-border);
  border-radius: var(--ant-border-radius);
  background: var(--ant-color-fill-quaternary);
  color: var(--ant-color-text);
  transition: border-color 0.2s;
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: grab;

  &:hover:not(:disabled) {
    border-color: var(--ant-color-primary);
  }
  &:disabled {
    opacity: 0.45;
    cursor: default;
  }
  & > small {
    color: var(--ant-color-text-tertiary);
    font-size: 11px;
  }
`;

/** The label line, with the mark of a kind that has variants at its end. */
const Name = styled.span`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;

  & > .anticon {
    color: var(--ant-color-primary);
    font-size: 18px;
  }
`;

const VARIANTS_TITLE = "Has variants: choose one when adding";

interface Props {
  onAdd: (kind: WidgetKind) => void;
  /** Adds a group in the first spot with room. */
  onAddGroup: () => void;
  disabled?: boolean;
}

/** The widget kinds, and a group: click one to put it in the first free spot, or drag it onto a cell. */
export function Palette({ onAdd, onAddGroup, disabled }: Props) {
  const click = (e: MouseEvent<HTMLButtonElement>) => onAdd(e.currentTarget.dataset.kind as WidgetKind);
  const dragStart = (e: DragEvent<HTMLButtonElement>) => {
    const kind = e.currentTarget.dataset.kind!;
    e.dataTransfer.setData(DRAG_PREFIX + kind, kind);
    e.dataTransfer.effectAllowed = "copy";
  };
  const groupDragStart = (e: DragEvent<HTMLButtonElement>) => {
    e.dataTransfer.setData(GROUP_DRAG, "group");
    e.dataTransfer.effectAllowed = "copy";
  };

  return (
    <Nav aria-label="Add a widget">
      <h3>Frames</h3>
      <Item
        type="button"
        draggable={!disabled}
        onClick={onAddGroup}
        onDragStart={groupDragStart}
        disabled={disabled}
        title="A frame and title around widgets. Click to add, or drag onto the grid; dragging over empty cells draws one too."
      >
        Group
        <small>A frame and title around widgets</small>
      </Item>
      {GROUPS.map((group) => (
        <Fragment key={group.title}>
          <h3>{group.title}</h3>
          {group.items.map((item) => (
            <Item
              key={item.kind}
              type="button"
              data-kind={item.kind}
              draggable={!disabled}
              onClick={click}
              onDragStart={dragStart}
              disabled={disabled}
              title={`${item.hint}. Click to add, or drag onto the grid${hasVariants(item.kind) ? "; then choose a variant" : ""}.`}
            >
              <Name>
                {item.label}
                {hasVariants(item.kind) && <AppstoreAddOutlined aria-label={VARIANTS_TITLE} title={VARIANTS_TITLE} />}
              </Name>
              <small>{item.hint}</small>
            </Item>
          ))}
        </Fragment>
      ))}
    </Nav>
  );
}
