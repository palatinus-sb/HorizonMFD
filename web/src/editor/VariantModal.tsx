import styled from "@emotion/styled";
import { Input, Modal } from "antd";
import { Fragment, useState, type ChangeEvent, type KeyboardEvent, type MouseEvent } from "react";
import { layoutFontVars } from "../layout/fonts";
import { effectiveTheme } from "../layout/presets";
import { themeVars } from "../layout/theme";
import type { Layout, Widget, WidgetKind } from "../layout/types";
import type { ValueContext } from "../layout/values";
import type { KindVariant } from "../widgets/kind";
import { KINDS, kindVariants } from "../widgets/registry";
import { searchItems } from "./search";
import { STATE_LABELS, designSize, WidgetPreview } from "./StateStrip";

// Adding a kind that has variants (KindDef.variants): the variants on the left, the chosen one
// drawn on the right, as the canvas would, with each of its states under it. The widget is made
// from the variant and is its own from then on.

/** px: the box the big preview fits in, and the side of each state tile under it. */
const PREVIEW_BOX = 220;
const STATE_BOX = 60;

const Body = styled.div`
  display: grid;
  grid-template-columns: 220px 1fr;
  gap: 16px;
  min-height: 320px;

  /* As high as the full list, so the window doesn't jump while a search shortens it. */
  &[data-searchable="true"] {
    height: 460px;
  }
`;

/** A kind with more variants than this gets a search field. */
const SEARCH_FROM = 20;

const Side = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
`;

const GroupTitle = styled.div`
  margin: 10px 0 2px 9px;
  color: var(--ant-color-text-secondary);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
`;

/** Over what a search found by more than the label, with a line above it. */
const Separator = styled(GroupTitle)`
  margin: 8px 0 2px;
  padding: 8px 9px 0;
  border-top: 1px solid var(--ant-color-split);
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

/** The places in the list of the variants a search finds: by label, then by their group or keywords. */
export function findVariants(variants: readonly Pick<KindVariant<Widget>, "label" | "group" | "keywords">[], search: string) {
  return searchItems([...variants.keys()], search, (i) => variants[i]);
}

/** The modal's body: the variants and the chosen one's preview. */
export function VariantPicker({ kind, layout, ctx, selected, onSelect, onPick }: PickerProps) {
  const variants = kindVariants(kind);
  const [search, setSearch] = useState("");
  const searchable = variants.length > SEARCH_FROM;
  const searching = search.trim() !== "";
  const { byLabel, others } = findVariants(variants, search);
  const shown = [...byLabel, ...others];
  const variant = variants[selected];
  const widget = previewWidget(kind, variant);
  const design = designSize(layout, widget);
  const def = KINDS[kind];
  const states = def.states ?? [];

  const onChoose = (e: MouseEvent<HTMLButtonElement>) => onSelect(Number(e.currentTarget.dataset.index));
  const onDouble = (e: MouseEvent<HTMLButtonElement>) => onPick(variants[Number(e.currentTarget.dataset.index)]);
  const onSearch = (e: ChangeEvent<HTMLInputElement>) => {
    const text = e.target.value;
    setSearch(text);
    // The best match, so Enter adds it.
    const found = findVariants(variants, text);
    const best = found.byLabel.at(0) ?? found.others.at(0);
    if (best !== undefined) onSelect(best);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step !== 0) {
      e.preventDefault();
      if (shown.length === 0) return;
      const next = shown[(shown.indexOf(selected) + step + shown.length) % shown.length];
      onSelect(next);
      const choice = e.currentTarget.querySelector<HTMLButtonElement>(`[data-index="${next}"]`);
      // From the search field the arrows choose without leaving it.
      if (e.target instanceof HTMLInputElement) choice?.scrollIntoView({ block: "nearest" });
      else choice?.focus();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shown.includes(selected)) onPick(variant);
    }
  };

  return (
    <Body data-searchable={searchable}>
      <Side onKeyDown={onKey}>
        {searchable && <Input value={search} onChange={onSearch} placeholder="Search…" aria-label="Search the variants" allowClear autoFocus />}
        {/* A new list for each search, so it starts at the best match and not where the last one was scrolled to. */}
        <List key={search} role="listbox" aria-label={`${def.label} variants`}>
          {shown.map((i, at) => {
            const v = variants[i];
            const { group } = v;
            // Search results are by how well they match, so each says its group itself.
            const note = searching ? [group, v.hint].filter(Boolean).join(" · ") : v.hint;
            return (
              <Fragment key={v.id}>
                {searching && at > 0 && at === byLabel.length && <Separator role="presentation">Other matches</Separator>}
                {!searching && group && (at === 0 || variants[shown[at - 1]].group !== group) && <GroupTitle role="presentation">{group}</GroupTitle>}
                <Choice
                  type="button"
                  role="option"
                  data-index={i}
                  aria-selected={i === selected}
                  aria-pressed={i === selected}
                  onClick={onChoose}
                  onDoubleClick={onDouble}
                  autoFocus={!searchable && i === selected}
                >
                  {v.label}
                  {note && <small title={note}>{note}</small>}
                </Choice>
              </Fragment>
            );
          })}
          {shown.length === 0 && <Note>Nothing found.</Note>}
        </List>
      </Side>
      <Stage style={{ ...themeVars(effectiveTheme(layout, ctx)), ...layoutFontVars(layout.font) }} aria-label={`${variant.label} preview`}>
        <BigBox>
          {/* Live values where there are any, never dimmed for missing ones. */}
          <WidgetPreview widget={widget} ctx={ctx} design={design} scale={Math.min(PREVIEW_BOX / design.width, PREVIEW_BOX / design.height)} options={{ forced: def.variantState ?? "idle" }} />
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

/** "a vital", "an activity". */
const withArticle = (noun: string) => `${/^[aeiou]/i.test(noun) ? "an" : "a"} ${noun}`;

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
      title={kind ? `Add ${withArticle(KINDS[kind].label.toLowerCase())}` : undefined}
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
