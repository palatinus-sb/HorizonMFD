import styled from "@emotion/styled";
import { useState, type ChangeEvent, type KeyboardEvent } from "react";
import { getPath } from "../layout/values";
import type { SectionState } from "../types";
import { Hint, Input } from "./controls";
import { childrenOf, indexesInPath, isBindable, itemHint, listIndexes, searchFields, sectionNodes, type FieldNode, type Schema, type ValueKind } from "./schema";

const Box = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

const Tree = styled.ul`
  max-height: 320px;
  margin: 0;
  padding: 4px 0;
  overflow-x: hidden;
  overflow-y: auto;
  border: 1px solid var(--ant-color-border);
  border-radius: var(--ant-border-radius);
  background: var(--ant-color-bg-layout);
  list-style: none;
  font-size: 12px;

  & ul {
    margin: 0;
    padding: 0 0 0 14px;
    list-style: none;
  }
`;

const NodeButton = styled.button`
  display: flex;
  align-items: baseline;
  gap: 6px;
  width: 100%;
  padding: 2px 8px;
  border: none;
  background: transparent;
  color: var(--ant-color-text);
  font: inherit;
  text-align: left;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--ant-color-fill-tertiary);
  }
  &:disabled {
    color: var(--ant-color-text-tertiary);
    cursor: default;
  }
  &[aria-current="true"] {
    background: var(--ant-color-primary-bg);
    color: var(--ant-color-primary);
  }
  & > i {
    flex: none;
    width: 10px;
    color: var(--ant-color-text-tertiary);
    font-style: normal;
  }
  /* Long paths (search results) are cut at the start, where they repeat the section. */
  & > span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  & > span[data-path="true"] {
    direction: rtl;
    text-align: left;
  }
  & > small {
    flex: none;
    color: var(--ant-color-text-tertiary);
  }
  & > output {
    margin-left: auto;
    overflow: hidden;
    color: var(--ant-color-success);
    font-family: ui-monospace, monospace;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 45%;
  }
`;

const Empty = styled.li`
  padding: 4px 8px;
  color: var(--ant-color-text-tertiary);
`;

/** "Other item…": an index of a list typed by hand, for items it doesn't have right now. */
const AddItem = styled.li`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px 2px 24px;
  color: var(--ant-color-text-tertiary);

  & > input {
    width: 64px;
    padding: 0 4px;
    border: 1px solid var(--ant-color-border);
    border-radius: var(--ant-border-radius-sm);
    background: var(--ant-color-bg-container);
    color: var(--ant-color-text);
    font: inherit;
  }
  & > button {
    padding: 0 6px;
    border: 1px solid var(--ant-color-border);
    border-radius: var(--ant-border-radius-sm);
    background: transparent;
    color: var(--ant-color-primary);
    font: inherit;
    cursor: pointer;
  }
  & > button:disabled {
    color: var(--ant-color-text-tertiary);
    cursor: default;
  }
`;

const KIND_LABEL: Record<ValueKind, string> = {
  number: "number",
  boolean: "yes/no",
  enum: "choice",
  string: "text",
  message: "",
  list: "list",
  map: "map",
};

/** The highest list index that can be typed in. */
const MAX_INDEX = 999;

/** A live value, short enough for a tree row. */
function shortValue(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "number") return String(Math.round(value * 1000) / 1000);
  if (typeof value === "string") return value.length > 28 ? `${value.slice(0, 27)}…` : value;
  if (typeof value === "boolean") return value ? "true" : "false";
  return "";
}

/** The list items added by hand (or from the chosen field), by list key. */
type ExtraItems = ReadonlyMap<string, readonly number[]>;

interface RowProps {
  node: FieldNode;
  schema: Schema;
  sections: Record<string, SectionState | null | undefined>;
  expanded: ReadonlySet<string>;
  extra: ExtraItems;
  selected: string | null;
  accept: (kind: ValueKind) => boolean;
  /** Search results show their full path. */
  fullPath?: boolean;
  onToggle: (key: string) => void;
  onAddItem: (listKey: string, index: number) => void;
  onPick: (node: FieldNode) => void;
}

const keyOf = (node: FieldNode) => `${node.section}:${node.path}`;

/** A list item's index, from its label ("[2]"), or undefined for other nodes. */
const itemIndex = (node: FieldNode) => /^\[(\d+)\]$/.exec(node.label)?.[1];

function OtherItem({ listKey, onAdd }: { listKey: string; onAdd: (listKey: string, index: number) => void }) {
  const [text, setText] = useState("");
  const n = Number(text);
  const valid = text.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= MAX_INDEX;
  const add = () => {
    if (!valid) return;
    onAdd(listKey, n);
    setText("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      add();
    }
  };
  return (
    <AddItem>
      <span>Other item</span>
      <input type="number" min={0} max={MAX_INDEX} step={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} placeholder="index" aria-label="List item index" />
      <button type="button" onClick={add} disabled={!valid}>
        Add
      </button>
    </AddItem>
  );
}

function Row({ node, schema, sections, expanded, extra, selected, accept, fullPath, onToggle, onAddItem, onPick }: RowProps) {
  const key = keyOf(node);
  const open = expanded.has(key);
  const pickable = accept(node.kind);
  const click = () => {
    if (pickable) onPick(node);
    else if (node.branch) onToggle(key);
  };
  const data = sections[node.section]?.data;
  const liveValue = pickable || node.kind === "list" || itemIndex(node) !== undefined ? getPath(data, node.path) : undefined;
  const items = node.kind === "list" ? listIndexes(liveValue, extra.get(key)) : undefined;
  const children = open && node.branch ? childrenOf(schema, node, items) : [];
  const live = pickable ? shortValue(liveValue) : "";
  const hint = !pickable && itemIndex(node) !== undefined ? itemHint(liveValue) : undefined;
  const kindLabel = node.kind === "list" && Array.isArray(liveValue) ? `list · ${liveValue.length}` : KIND_LABEL[node.kind];

  return (
    <li>
      <NodeButton type="button" onClick={click} disabled={!pickable && !node.branch} aria-current={selected === key || undefined} aria-expanded={node.branch ? open : undefined}>
        <i>{node.branch ? (open ? "▾" : "▸") : ""}</i>
        {fullPath ? (
          <span data-path="true" title={`${node.section}.${node.path}`}>
            {/* An LTR mark keeps the dots in place inside the right-to-left box. */}
            {`‎${node.section}.${node.path}‎`}
          </span>
        ) : (
          <span>{node.label}</span>
        )}
        <small>{kindLabel}</small>
        {(live || hint) && <output title={hint}>{live || hint}</output>}
      </NodeButton>
      {open && node.branch && (
        <ul>
          {children.map((child) => (
            <Row
              key={keyOf(child)}
              node={child}
              schema={schema}
              sections={sections}
              expanded={expanded}
              extra={extra}
              selected={selected}
              accept={accept}
              onToggle={onToggle}
              onAddItem={onAddItem}
              onPick={onPick}
            />
          ))}
          {node.kind === "list" && <OtherItem listKey={key} onAdd={onAddItem} />}
        </ul>
      )}
    </li>
  );
}

interface Props {
  schema: Schema;
  sections: Record<string, SectionState | null | undefined>;
  /** The field chosen now, to highlight and open its branch. */
  value?: { section: string; path: string };
  onPick: (node: FieldNode) => void;
  /** Which kinds of value can be picked; others are shown greyed out. Default: any single value. */
  accept?: (kind: ValueKind) => boolean;
}

/** Opens the branches down to a path, so the current field is visible. */
function branchesTo(value: { section: string; path: string } | undefined): Set<string> {
  const open = new Set<string>();
  if (!value) return open;
  open.add(`${value.section}:`);
  const segments = value.path.split(".");
  for (let i = 1; i < segments.length; i++) open.add(`${value.section}:${segments.slice(0, i).join(".")}`);
  return open;
}

/** The list items the chosen field is in, so they show even when the live list is shorter (or there's no data). */
function itemsOf(value: { section: string; path: string } | undefined): Map<string, number[]> {
  const items = new Map<string, number[]>();
  if (!value) return items;
  for (const [list, index] of indexesInPath(value.path)) items.set(`${value.section}:${list}`, [index]);
  return items;
}

/**
 * The telemetry fields from GET /schema, as a tree (sections → fields) with the live value next to
 * each, and a search over all paths. A list shows the items it has now; others can be added by index.
 */
export function FieldPicker({ schema, sections, value, onPick, accept = isBindable }: Props) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => branchesTo(value));
  const [extra, setExtra] = useState<ExtraItems>(() => itemsOf(value));
  const roots = sectionNodes(schema);
  const results = query.trim() ? searchFields(schema, query).filter((n) => accept(n.kind)) : null;
  const selected = value ? `${value.section}:${value.path}` : null;

  const onSearch = (e: ChangeEvent<HTMLInputElement>) => setQuery(e.target.value);
  const onToggle = (key: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  // The new item shows (opened, when it has fields of its own) under its list.
  const onAddItem = (listKey: string, index: number) => {
    setExtra((current) => new Map(current).set(listKey, [...(current.get(listKey) ?? []), index]));
    setExpanded((current) => new Set(current).add(listKey).add(`${listKey}.${index}`));
  };
  const rowProps = { schema, sections, expanded, extra, selected, accept, onToggle, onAddItem, onPick };

  return (
    <Box>
      <Input type="search" value={query} onChange={onSearch} placeholder="Search fields, e.g. gear or fuel" aria-label="Search fields" />
      {results && results.length > 0 && <Hint>Lists show their first item here: open the list in the tree for the others.</Hint>}
      <Tree role="tree">
        {results
          ? results.length === 0
            ? <Empty>No field matches.</Empty>
            : results.map((node) => <Row key={keyOf(node)} node={node} fullPath {...rowProps} />)
          : roots.map((node) => <Row key={keyOf(node)} node={node} {...rowProps} />)}
      </Tree>
    </Box>
  );
}
