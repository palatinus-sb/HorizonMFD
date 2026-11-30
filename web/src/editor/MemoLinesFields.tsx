import styled from "@emotion/styled";
import { useState, type CSSProperties, type DragEvent } from "react";
import { resolveColor } from "../layout/theme";
import type { Condition, MemoLine } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { ConditionEditor } from "./ConditionEditor";
import { Hint, Inline, PanelButton, PanelSection } from "./controls";
import { ColorRow, TemplateRow } from "./fields";
import { moveBy, moveTo, removeAt, replaceAt } from "./listOps";
import { withPatch } from "./ops";

// A memo's lines as a list of collapsed rows (Look tab): each shows its text, color and whether it has a
// condition, and opens to edit its text and color. Rows are reordered by dragging their handle (or
// with ↑ ↓). Their conditions are in the Data tab (MemoConditionsFields).

const List = styled.ol`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
`;

const Item = styled.li`
  border: 1px solid var(--ant-color-border);
  border-radius: var(--ant-border-radius);
  background: var(--ant-color-bg-container);

  &[data-open="true"] {
    border-color: var(--ant-color-primary-border);
  }
  &[data-dragging="true"] {
    opacity: 0.4;
  }
  /* Where a dragged line will land: above this one (dragged up) or below it (dragged down). */
  &[data-drop="before"] {
    box-shadow: 0 -3px 0 var(--ant-color-primary);
  }
  &[data-drop="after"] {
    box-shadow: 0 3px 0 var(--ant-color-primary);
  }
`;

const Head = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  padding: 0 4px;
`;

const Handle = styled.span`
  flex: none;
  padding: 4px 2px;
  color: var(--ant-color-text-tertiary);
  cursor: grab;
  user-select: none;
`;

const Toggle = styled.button`
  display: flex;
  flex: 1;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 4px 2px;
  border: none;
  background: none;
  color: var(--ant-color-text);
  font: inherit;
  text-align: left;
  cursor: pointer;

  & > .text {
    overflow: hidden;
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  & > small {
    flex: none;
    color: var(--ant-color-text-secondary);
  }
`;

const Chevron = styled.span`
  flex: none;
  width: 10px;
  color: var(--ant-color-text-secondary);
  transition: transform 0.15s;

  [data-open="true"] & {
    transform: rotate(90deg);
  }
`;

const Dot = styled.span`
  flex: none;
  width: 10px;
  height: 10px;
  border: 1px solid var(--ant-color-border);
  border-radius: 50%;
  background: var(--dot);
`;

const Body = styled.div`
  padding: 0 8px 8px;
`;

const Small = styled(PanelButton)`
  padding-inline: 6px;
`;

interface Props {
  lines: MemoLine[];
  defaultColor: string;
  ctx: ValueContext;
  theme?: Record<string, string>;
  onChange: (lines: MemoLine[], field: string) => void;
}

/** Ids for the lines while they are edited (not saved): they keep each row's open state as lines move. */
function useLineIds(count: number) {
  const [ids, setIds] = useState(() => Array.from({ length: count }, (_, i) => i));
  const [next, setNext] = useState(count);
  // The lines changed from elsewhere (undo, another field): follow their count.
  if (ids.length !== count) {
    const added = Math.max(0, count - ids.length);
    setIds(ids.length > count ? ids.slice(0, count) : [...ids, ...Array.from({ length: added }, (_, i) => next + i)]);
    setNext(next + added);
  }
  const take = () => {
    setNext(next + 1);
    return next;
  };
  return { ids, setIds, take };
}

export function MemoLinesFields({ lines, defaultColor, ctx, theme, onChange }: Props) {
  const { ids, setIds, take } = useLineIds(lines.length);
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set(lines.length === 1 ? [0] : []));
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  const add = () => {
    const id = take();
    setIds([...ids, id]);
    setOpen(new Set([...open, id]));
    onChange([...lines, { text: "MEMO" }], "add");
  };
  const move = (from: number, to: number) => {
    if (from === to) return;
    setIds(moveTo(ids, from, to));
    onChange(moveTo(lines, from, to), "move");
  };
  const remove = (index: number) => {
    setIds(removeAt(ids, index));
    onChange(removeAt(lines, index), "remove");
  };
  const toggle = (id: number) => {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpen(next);
  };
  const allOpen = lines.length > 0 && ids.every((id) => open.has(id));
  const toggleAll = () => setOpen(new Set(allOpen ? [] : ids));

  const endDrag = () => {
    setDragging(null);
    setOver(null);
  };
  const drop = () => {
    if (dragging !== null && over !== null) move(dragging, over);
    endDrag();
  };

  return (
    <PanelSection>
      {lines.length === 0 ? (
        <Hint>No lines yet.</Hint>
      ) : (
        <List aria-label="Memo lines">
          {lines.map((line, i) => (
            <LineRow
              key={ids[i]}
              index={i}
              count={lines.length}
              line={line}
              open={open.has(ids[i])}
              dragging={dragging === i}
              drop={dragging === null || over !== i || dragging === i ? undefined : dragging > i ? "before" : "after"}
              defaultColor={defaultColor}
              ctx={ctx}
              theme={theme}
              onToggle={() => toggle(ids[i])}
              onLine={(next, field) => onChange(replaceAt(lines, i, next), `${i}.${field}`)}
              onMove={(by) => {
                setIds(moveBy(ids, i, by));
                onChange(moveBy(lines, i, by), "move");
              }}
              onRemove={() => remove(i)}
              onDragStart={() => setDragging(i)}
              onDragOver={() => setOver(i)}
              onDrop={drop}
              onDragEnd={endDrag}
            />
          ))}
        </List>
      )}
      <Inline>
        <PanelButton type="button" onClick={add}>
          Add a line
        </PanelButton>
        {lines.length > 1 && (
          <PanelButton type="button" onClick={toggleAll}>
            {allOpen ? "Collapse all" : "Expand all"}
          </PanelButton>
        )}
      </Inline>
      {lines.length > 1 && <Hint>Drag a line by its handle (⠿) to reorder.</Hint>}
    </PanelSection>
  );
}

interface RowProps {
  index: number;
  count: number;
  line: MemoLine;
  open: boolean;
  dragging: boolean;
  drop: "before" | "after" | undefined;
  defaultColor: string;
  ctx: ValueContext;
  theme?: Record<string, string>;
  onToggle: () => void;
  onLine: (line: MemoLine, field: string) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
  onDragStart: () => void;
  onDragOver: () => void;
  onDrop: () => void;
  onDragEnd: () => void;
}

function LineRow({ index, count, line, open, dragging, drop, defaultColor, ctx, theme, onToggle, onLine, onMove, onRemove, onDragStart, onDragOver, onDrop, onDragEnd }: RowProps) {
  const n = index + 1;
  const set = (patch: Partial<MemoLine>, field: string) => onLine(withPatch(line, patch), field);
  const onText = (text: string | undefined) => set({ text: text ?? "" }, "text");
  const onColor = (color: string | undefined) => set({ color }, "color");
  const up = () => onMove(-1);
  const down = () => onMove(1);

  const dragStart = (e: DragEvent<HTMLElement>) => {
    e.dataTransfer.effectAllowed = "move";
    // Firefox starts a drag only with data set.
    e.dataTransfer.setData("text/plain", line.text);
    onDragStart();
  };
  const dragOver = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    onDragOver();
  };
  const dropHere = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    onDrop();
  };

  const color = resolveColor(line.color ?? defaultColor, theme) ?? "transparent";
  return (
    <Item data-open={open} data-dragging={dragging || undefined} data-drop={drop} onDragOver={dragOver} onDrop={dropHere}>
      <Head draggable onDragStart={dragStart} onDragEnd={onDragEnd}>
        <Handle aria-hidden title="Drag to reorder">
          ⠿
        </Handle>
        <Toggle type="button" onClick={onToggle} aria-expanded={open} aria-label={`Line ${n}: ${line.text || "empty"}`}>
          <Chevron aria-hidden>▸</Chevron>
          <Dot aria-hidden style={{ "--dot": color } as CSSProperties} />
          <span className="text">{line.text || "(empty)"}</span>
          {line.when && <small title="Shown only while its condition matches (Data tab)">if…</small>}
        </Toggle>
        <Small type="button" onClick={up} disabled={index === 0} aria-label={`Move line ${n} up`}>
          ↑
        </Small>
        <Small type="button" onClick={down} disabled={index === count - 1} aria-label={`Move line ${n} down`}>
          ↓
        </Small>
        <Small type="button" onClick={onRemove} aria-label={`Remove line ${n}`} title="Remove">
          ×
        </Small>
      </Head>
      {open && (
        <Body>
          <TemplateRow label="Text" value={line.text} onChange={onText} placeholder="e.g. PARK BRK" ctx={ctx} />
          <ColorRow label="Color" value={line.color} onChange={onColor} theme={theme} defaultLabel="Active" defaultColor={defaultColor} />
        </Body>
      )}
    </Item>
  );
}

const LineName = styled.h4`
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  margin: 4px 0 0;
  color: var(--ant-color-text);
  font-size: 13px;
  font-weight: 600;

  & > .text {
    overflow: hidden;
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
`;

interface ConditionsProps {
  lines: MemoLine[];
  defaultColor: string;
  ctx: ValueContext;
  theme?: Record<string, string>;
  onChange: (lines: MemoLine[], field: string) => void;
}

/** When each memo line shows (Data tab); lines are added, removed and reordered in the Look tab. */
export function MemoConditionsFields({ lines, defaultColor, ctx, theme, onChange }: ConditionsProps) {
  return (
    <PanelSection>
      <h3>Shown when</h3>
      {lines.length === 0 ? (
        <Hint>No lines yet: add them in the Look tab.</Hint>
      ) : (
        lines.map((line, i) => {
          const onWhen = (when: Condition | undefined) => onChange(replaceAt(lines, i, withPatch(line, { when })), `${i}.when`);
          const color = resolveColor(line.color ?? defaultColor, theme) ?? "transparent";
          return (
            <div key={i}>
              <LineName>
                <Dot aria-hidden style={{ "--dot": color } as CSSProperties} />
                <span className="text">
                  {i + 1}. {line.text || "(empty)"}
                </span>
              </LineName>
              <ConditionEditor value={line.when} onChange={onWhen} ctx={ctx} emptyText="Always shown. Choose a field to show it only when…" />
            </div>
          );
        })
      )}
    </PanelSection>
  );
}
