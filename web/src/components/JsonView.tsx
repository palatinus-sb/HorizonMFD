import { css, keyframes } from "@emotion/react";
import styled from "@emotion/styled";
import { createContext, Fragment, memo, use, useEffect, useState } from "react";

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

interface NodeProps {
  value: unknown;
  depth: number;
}

function JsonNode({ value, depth }: NodeProps) {
  if (value === null || typeof value !== "object") {
    return <JsonLeaf value={value} />;
  }

  const isArray = Array.isArray(value);
  const entries: Array<[string, unknown]> = isArray
    ? (value as unknown[]).map((v, i) => [String(i), v])
    : Object.entries(value as Record<string, unknown>);
  const [open, close] = isArray ? ["[", "]"] : ["{", "}"];

  if (entries.length === 0) {
    return <JsonLeaf value={null} text={open + close} />;
  }

  const pad = INDENT.repeat(depth + 1);
  return (
    <>
      <Punct>{open}</Punct>
      {"\n"}
      {entries.map(([key, child], i) => (
        <Fragment key={key}>
          {pad}
          {!isArray && (
            <>
              <Key>{JSON.stringify(key)}</Key>
              <Punct>: </Punct>
            </>
          )}
          <JsonNode value={child} depth={depth + 1} />
          {i < entries.length - 1 && <Punct>,</Punct>}
          {"\n"}
        </Fragment>
      ))}
      {INDENT.repeat(depth)}
      <Punct>{close}</Punct>
    </>
  );
}

/** JSON pretty-printer (same layout as JSON.stringify(v, null, 2)) with per-value change highlighting. */
export const JsonView = memo(function JsonView({ value }: { value: Json | unknown }) {
  // Flip to "live" after the first commit so the initial render does not flash everything.
  const [live, setLive] = useState(false);
  useEffect(() => setLive(true), []);
  return (
    <LiveContext value={live}>
      <JsonNode value={value} depth={0} />
    </LiveContext>
  );
});
