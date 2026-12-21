import { css, keyframes } from "@emotion/react";
import styled from "@emotion/styled";
import { createContext, Fragment, use, useEffect, useState, type MouseEvent } from "react";

const INDENT = "  ";

const flashAnim = keyframes`
  from { background-color: rgba(210, 153, 34, 0.55); }
  to   { background-color: transparent; }
`;

// Must go through `css` so Emotion injects the keyframes (a plain template string would not).
const flashStyle = css`
  animation: ${flashAnim} 1s ease-out forwards;

  @media (prefers-reduced-motion: reduce) {
    animation: none;
    outline: 1px solid rgba(210, 153, 34, 0.6);
  }
`;

const Value = styled.span<{ kind: string; flash: boolean }>`
  border-radius: 2px;
  color: ${(p) =>
    p.kind === "string"
      ? "#a5d6ff"
      : p.kind === "number"
        ? "#79c0ff"
        : p.kind === "boolean"
          ? "#ff7b72"
          : "#8b949e"};
  ${(p) => (p.flash ? flashStyle : null)}
`;

const Key = styled.span`
  color: #d2a8ff;
`;

const Punct = styled.span`
  color: #6e7681;
`;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function kindOf(value: unknown): string {
  return value === null ? "null" : typeof value;
}

function formatLeaf(value: unknown): string {
  if (value === undefined) return "undefined";
  return JSON.stringify(value) ?? String(value);
}

/**
 * True once the JsonView has rendered its first data. Leaves mounting after that are new
 * fields (or a value that changed shape, e.g. null → object) and flash on mount.
 */
const LiveContext = createContext(false);

interface LeafProps {
  /** Primitive value to display. */
  value: unknown;
  /** Display text override (used for empty containers "{}" / "[]"). */
  text?: string;
}

/**
 * Renders a primitive value; flashes for 1 s when it is added or differs from the previous render.
 * Re-keying the span remounts it, which restarts the CSS animation without any timers.
 */
function JsonLeaf({ value, text }: LeafProps) {
  const live = use(LiveContext);
  const compareValue = text ?? value;
  const [prevValue, setPrevValue] = useState(compareValue);
  const [flashCount, setFlashCount] = useState(live ? 1 : 0);
  if (!Object.is(compareValue, prevValue)) {
    setPrevValue(compareValue);
    setFlashCount((c) => c + 1);
  }
  return (
    <Value key={flashCount} kind={text ? "punct" : kindOf(value)} flash={flashCount > 0}>
      {text ?? formatLeaf(value)}
    </Value>
  );
}

const Note = styled.span`
  color: #6e7681;
  font-style: italic;
`;

// One character wide, so "▾ " takes the place of the indent's last two spaces and the columns line up.
// Its click target reaches past it (::before): over the space after it and a bit of the indent.
const Caret = styled.button`
  position: relative;
  display: inline-block;
  width: 1ch;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  line-height: inherit;
  color: #6e7681;
  cursor: pointer;

  &::before {
    content: "";
    position: absolute;
    inset: -2px -1ch -2px -1.5ch;
  }
  &:hover {
    color: var(--ant-color-text);
  }
  &:focus-visible {
    outline: 1px solid var(--ant-color-primary);
    outline-offset: 1px;
  }
`;

const ToggleKey = styled(Key)`
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
`;

/** A node's id in the collapsed set: its key path. */
const pathId = (path: readonly string[]) => JSON.stringify(path);

function entriesOf(value: object): Array<[string, unknown]> {
  return Array.isArray(value) ? value.map((v, i) => [String(i), v]) : Object.entries(value);
}

/** A non-empty object or array: the only nodes that can collapse. */
function isContainer(value: unknown): value is object {
  return value !== null && typeof value === "object" && entriesOf(value).length > 0;
}

/** The ids of `value` (at `path`) and every container below it. */
function containerIds(value: unknown, path: string[], out: string[] = []): string[] {
  if (!isContainer(value)) return out;
  out.push(pathId(path));
  for (const [key, child] of entriesOf(value)) containerIds(child, [...path, key], out);
  return out;
}

export interface CollapseState {
  /** Ids of the collapsed nodes. */
  collapsed: ReadonlySet<string>;
  /** Collapses (or expands) the nodes with these ids. */
  setCollapsed: (ids: string[], collapse: boolean) => void;
}

const CollapseContext = createContext<CollapseState | null>(null);

interface NodeProps {
  value: unknown;
  depth: number;
  path: string[];
}

function JsonNode({ value, depth, path }: NodeProps) {
  const collapse = use(CollapseContext);

  if (value === null || typeof value !== "object") {
    return <JsonLeaf value={value} />;
  }

  const isArray = Array.isArray(value);
  const entries = entriesOf(value);
  const [open, close] = isArray ? ["[", "]"] : ["{", "}"];

  if (entries.length === 0) {
    return <JsonLeaf value={null} text={open + close} />;
  }

  if (collapse?.collapsed.has(pathId(path))) {
    const count = isArray
      ? `${entries.length} ${entries.length === 1 ? "item" : "items"}`
      : `${entries.length} ${entries.length === 1 ? "key" : "keys"}`;
    return (
      <>
        <Punct>
          {open}…{close}
        </Punct>
        <Note> {count}</Note>
      </>
    );
  }

  return (
    <>
      <Punct>{open}</Punct>
      {"\n"}
      {entries.map(([key, child], i) => {
        const childPath = [...path, key];
        const toggleable = collapse !== null && isContainer(child);
        const isCollapsed = toggleable && collapse.collapsed.has(pathId(childPath));
        // Alt+click applies to the whole subtree.
        const toggle = (e: MouseEvent) => {
          if (!collapse) return;
          const ids = e.altKey ? containerIds(child, childPath) : [pathId(childPath)];
          collapse.setCollapsed(ids, !isCollapsed);
        };
        return (
          <Fragment key={key}>
            {toggleable ? (
              <>
                {INDENT.repeat(depth)}
                <Caret
                  type="button"
                  onClick={toggle}
                  aria-expanded={!isCollapsed}
                  aria-label={`${isCollapsed ? "Expand" : "Collapse"} ${key}`}
                  title="Alt+click: the whole subtree"
                >
                  {isCollapsed ? "▸" : "▾"}
                </Caret>{" "}
              </>
            ) : (
              INDENT.repeat(depth + 1)
            )}
            {!isArray && (
              <>
                {toggleable ? (
                  <ToggleKey onClick={toggle}>{JSON.stringify(key)}</ToggleKey>
                ) : (
                  <Key>{JSON.stringify(key)}</Key>
                )}
                <Punct>: </Punct>
              </>
            )}
            <JsonNode value={child} depth={depth + 1} path={childPath} />
            {i < entries.length - 1 && <Punct>,</Punct>}
            {"\n"}
          </Fragment>
        );
      })}
      {INDENT.repeat(depth)}
      <Punct>{close}</Punct>
    </>
  );
}

interface ViewProps {
  value: Json | unknown;
  /** Makes objects and arrays below the root collapsible; the state is kept by the caller. */
  collapse?: CollapseState;
}

/** JSON pretty-printer (same layout as JSON.stringify(v, null, 2)) with per-value change highlighting. */
export function JsonView({ value, collapse }: ViewProps) {
  // Flip to "live" after the first commit so the initial render does not flash everything.
  const [live, setLive] = useState(false);
  useEffect(() => setLive(true), []);
  return (
    <LiveContext value={live}>
      <CollapseContext value={collapse ?? null}>
        <JsonNode value={value} depth={0} path={[]} />
      </CollapseContext>
    </LiveContext>
  );
}
