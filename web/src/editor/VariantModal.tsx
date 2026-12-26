import styled from "@emotion/styled";
import { Modal } from "antd";
import { useState, type KeyboardEvent, type MouseEvent } from "react";
import { layoutFontVars } from "../layout/fonts";
import { effectiveTheme } from "../layout/presets";
import { themeVars } from "../layout/theme";
import type { Layout, Widget, WidgetKind } from "../layout/types";
import type { ValueContext } from "../layout/values";
import type { KindVariant } from "../widgets/kind";
import { KINDS, kindVariants } from "../widgets/registry";
import { STATE_LABELS, designSize, WidgetPreview } from "./StateStrip";

// Adding a kind that has variants (KindDef.variants): the variants on the left, the chosen one
// drawn on the right, as the canvas would, with each of its states under it. The widget is made
// from the variant and is its own from then on.

/** px: the box the big preview fits in, and the side of each state tile under it. */
const PREVIEW_BOX = 220;
const STATE_BOX = 60;

const Body = styled.div`
  display: grid;
  grid-template-columns: minmax(180px, 220px) 1fr;
  gap: 16px;
  min-height: 320px;
`;

const List = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 420px;
  overflow-y: auto;
  padding-right: 4px;
`;

const Choice = styled.button`
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 6px 9px;
  border: 1px solid transparent;
  border-radius: var(--ant-border-radius);
  background: none;
  color: var(--ant-color-text);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;

  &:hover {
    background: var(--ant-color-fill-tertiary);
  }
  &[aria-pressed="true"] {
    border-color: var(--ant-color-primary);
    background: var(--ant-color-primary-bg);
  }
  & > small {
    overflow: hidden;
    color: var(--ant-color-text-tertiary);
    font-size: 11px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

/** The preview's side: the layout's own background, theme and font, as on the canvas. */
const Stage = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  padding: 16px;
  border-radius: var(--ant-border-radius-lg);
  background: var(--theme-background);
`;

const BigBox = styled.div`
  display: grid;
  place-items: center;
  width: ${PREVIEW_BOX}px;
  height: ${PREVIEW_BOX}px;
`;

const States = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
`;

const StateTile = styled.figure`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  margin: 0;
  color: var(--ant-color-text-secondary);
  font-size: 11px;
`;

const Note = styled.p`
  margin: 12px 0 0;
  color: var(--ant-color-text-tertiary);
  font-size: 12px;
`;

/** A preview widget of `kind` made from `variant`, at the kind's size. */
function previewWidget(kind: WidgetKind, variant: KindVariant<Widget>): Widget {
  const { w, h } = KINDS[kind].size;
  return { id: `preview-${variant.id}`, kind, position: { x: 0, y: 0, w, h }, ...variant.create() } as Widget;
}

interface PickerProps {
  kind: WidgetKind;
  layout: Layout;
  ctx: ValueContext;
  selected: number;
  onSelect: (index: number) => void;
  onPick: (variant: KindVariant<Widget>) => void;
}

/** The modal's body: the variants and the chosen one's preview. */
export function VariantPicker({ kind, layout, ctx, selected, onSelect, onPick }: PickerProps) {
  const variants = kindVariants(kind);
  const variant = variants[selected];
  const widget = previewWidget(kind, variant);
  const design = designSize(layout, widget);
  const def = KINDS[kind];
  const states = def.states ?? [];

  const onChoose = (e: MouseEvent<HTMLButtonElement>) => onSelect(Number(e.currentTarget.dataset.index));
  const onDouble = (e: MouseEvent<HTMLButtonElement>) => onPick(variants[Number(e.currentTarget.dataset.index)]);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step !== 0) {
      e.preventDefault();
      const next = (selected + step + variants.length) % variants.length;
      onSelect(next);
      e.currentTarget.querySelector<HTMLButtonElement>(`[data-index="${next}"]`)?.focus();
    } else if (e.key === "Enter") {
      e.preventDefault();
      onPick(variant);
    }
  };

  return (
    <Body>
      <List role="listbox" aria-label={`${def.label} variants`} onKeyDown={onKey}>
        {variants.map((v, i) => (
          <Choice
            key={v.id}
            type="button"
            role="option"
            data-index={i}
            aria-selected={i === selected}
            aria-pressed={i === selected}
            onClick={onChoose}
            onDoubleClick={onDouble}
            autoFocus={i === selected}
          >
            {v.label}
            {v.hint && <small title={v.hint}>{v.hint}</small>}
          </Choice>
        ))}
      </List>
      <Stage style={{ ...themeVars(effectiveTheme(layout, ctx)), ...layoutFontVars(layout.font) }} aria-label={`${variant.label} preview`}>
        <BigBox>
          {/* Live values where there are any, never dimmed for missing ones. */}
          <WidgetPreview widget={widget} ctx={ctx} design={design} scale={Math.min(PREVIEW_BOX / design.width, PREVIEW_BOX / design.height)} options={{ forced: "idle" }} />
        </BigBox>
        {states.length > 1 && (
          <States>
            {states.map((state) => (
              <StateTile key={state}>
                <WidgetPreview widget={widget} ctx={ctx} design={design} scale={Math.min(STATE_BOX / design.width, STATE_BOX / design.height)} options={{ forced: state }} />
                <figcaption>{def.stateLabels?.[state] ?? STATE_LABELS[state]}</figcaption>
              </StateTile>
            ))}
          </States>
        )}
      </Stage>
    </Body>
  );
}

interface Props {
  /** The kind being added; null keeps the modal closed. */
  kind: WidgetKind | null;
  layout: Layout;
  ctx: ValueContext;
  onPick: (variant: KindVariant<Widget>) => void;
  onCancel: () => void;
}

/** Which variant to add (the kinds with variants: KindDef.variants). */
export function VariantModal({ kind, layout, ctx, onPick, onCancel }: Props) {
  const [selected, setSelected] = useState(0);
  // Each time it opens, it starts at the first variant.
  const [openFor, setOpenFor] = useState<WidgetKind | null>(null);
  if (kind !== openFor) {
    setOpenFor(kind);
    setSelected(0);
  }
  const variants = kind ? kindVariants(kind) : [];
  const onOk = () => variants[selected] && onPick(variants[selected]);
  return (
    <Modal
      open={kind !== null && variants.length > 0}
      title={kind ? `Add a ${KINDS[kind].label.toLowerCase()}` : undefined}
      okText="Add"
      onOk={onOk}
      onCancel={onCancel}
      width={640}
      destroyOnHidden
    >
      {kind && variants.length > 0 && <VariantPicker kind={kind} layout={layout} ctx={ctx} selected={Math.min(selected, variants.length - 1)} onSelect={setSelected} onPick={onPick} />}
      <Note>It starts as this variant; change anything about it afterwards.</Note>
    </Modal>
  );
}
