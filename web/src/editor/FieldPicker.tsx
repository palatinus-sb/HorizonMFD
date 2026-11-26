import styled from "@emotion/styled";
import { memo, useCallback, useMemo, useState, type ChangeEvent } from "react";
import { getPath } from "../layout/values";
import type { SectionState } from "../types";
import { Input } from "./controls";
import { childrenOf, isBindable, searchFields, sectionNodes, type FieldNode, type Schema, type ValueKind } from "./schema";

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
  border: 1px solid #2a313b;
  border-radius: 6px;
  background: #0f1216;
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
  color: #e6edf3;
  font: inherit;
  text-align: left;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: #1c2128;
  }
  &:disabled {
    color: #6e7681;
    cursor: default;
  }
  &[aria-current="true"] {
    background: #11202f;
    color: #58a6ff;
  }
  & > i {
    flex: none;
    width: 10px;
    color: #6e7681;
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
    color: #7d8590;
  }
  & > output {
    margin-left: auto;
    overflow: hidden;
    color: #3dd68c;
    font-family: ui-monospace, monospace;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 45%;
  }
`;

const Empty = styled.li`
  padding: 4px 8px;
  color: #7d8590;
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

/** A live value, short enough for a tree row. */
function shortValue(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "number") return String(Math.round(value * 1000) / 1000);
  if (typeof value === "string") return value.length > 28 ? `${value.slice(0, 27)}…` : value;
  if (typeof value === "boolean") return value ? "true" : "false";
  return "";
}

interface RowProps {
  node: FieldNode;
  schema: Schema;
  sections: Record<string, SectionState | null | undefined>;
  expanded: ReadonlySet<string>;
  selected: string | null;
  accept: (kind: ValueKind) => boolean;
  /** Search results show their full path. */
  fullPath?: boolean;
  onToggle: (key: string) => void;
  onPick: (node: FieldNode) => void;
}

const keyOf = (node: FieldNode) => `${node.section}:${node.path}`;

const Row = memo(function Row({ node, schema, sections, expanded, selected, accept, fullPath, onToggle, onPick }: RowProps) {
  const key = keyOf(node);
  const open = expanded.has(key);
  const pickable = accept(node.kind);
  const click = useCallback(() => {
    if (pickable) onPick(node);
    else if (node.branch) onToggle(key);
  }, [pickable, node, key, onPick, onToggle]);
  const children = useMemo(() => (open && node.branch ? childrenOf(schema, node) : []), [open, node, schema]);
  const live = pickable ? shortValue(getPath(sections[node.section]?.data, node.path)) : "";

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
        <small>{KIND_LABEL[node.kind]}</small>
        {live && <output>{live}</output>}
      </NodeButton>
      {open && children.length > 0 && (
        <ul>
          {children.map((child) => (
            <Row key={keyOf(child)} node={child} schema={schema} sections={sections} expanded={expanded} selected={selected} accept={accept} onToggle={onToggle} onPick={onPick} />
          ))}
        </ul>
      )}
    </li>
  );
});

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

/**
 * The telemetry fields from GET /schema, as a tree (sections → fields) with the live value next to
 * each, and a search over all paths.
 */
export function FieldPicker({ schema, sections, value, onPick, accept = isBindable }: Props) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => branchesTo(value));
  const roots = useMemo(() => sectionNodes(schema), [schema]);
  const results = useMemo(() => (query.trim() ? searchFields(schema, query).filter((n) => accept(n.kind)) : null), [schema, query, accept]);
  const selected = value ? `${value.section}:${value.path}` : null;

  const onSearch = useCallback((e: ChangeEvent<HTMLInputElement>) => setQuery(e.target.value), []);
  const onToggle = useCallback(
    (key: string) =>
      setExpanded((current) => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      }),
    [],
  );

  return (
    <Box>
      <Input type="search" value={query} onChange={onSearch} placeholder="Search fields, e.g. gear or fuel" aria-label="Search fields" />
      <Tree role="tree">
        {results
          ? results.length === 0
            ? <Empty>No field matches.</Empty>
            : results.map((node) => (
                <Row key={keyOf(node)} node={node} schema={schema} sections={sections} expanded={expanded} selected={selected} accept={accept} fullPath onToggle={onToggle} onPick={onPick} />
              ))
          : roots.map((node) => (
              <Row key={keyOf(node)} node={node} schema={schema} sections={sections} expanded={expanded} selected={selected} accept={accept} onToggle={onToggle} onPick={onPick} />
            ))}
      </Tree>
    </Box>
  );
}
