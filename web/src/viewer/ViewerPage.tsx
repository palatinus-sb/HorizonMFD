import styled from "@emotion/styled";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { useHub } from "../hub/HubProvider";
import { createHubDispatcher, noInput, type RejectedPress } from "../hub/InputDispatcher";
import { useHubTelemetry } from "../hub/useHubTelemetry";
import { useScreenReport } from "../hub/useScreenReport";
import { aspectMismatch, needsRotation, rotatedSize, type Size } from "../layout/fit";
import { isPendingOver, startPending, type PendingPress } from "../layout/states";
import { themeVars } from "../layout/theme";
import type { Widget } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { useDocumentTitle } from "../useDocumentTitle";
import { useNow } from "../useTelemetry";
import { connectionProblem } from "./connectionProblem";
import { hasActions, inputProblem, rejectionMessage } from "./inputStatus";
import { useCoarsePointer, useFullscreen, useOrientationLock, useViewportSize, useWakeLock } from "./useBrowserFeatures";
import { useLayout } from "./useLayouts";
import { ViewerGrid } from "./ViewerGrid";

/** How long the "not sent" message for a rejected press stays. */
const REJECTION_SHOWN_MS = 4000;

/**
 * The whole viewer. Turned (`turn` = the viewport's size), it is laid out the other way round and
 * rotated a quarter turn clockwise into place, so the layout shows in its own orientation.
 */
const Screen = styled.div<{ turn: Size | null }>`
  display: flex;
  flex-direction: column;
  height: 100dvh;
  ${(p) =>
    p.turn &&
    `position: fixed;
    top: 0;
    left: 0;
    width: ${p.turn.height}px;
    height: ${p.turn.width}px;
    transform-origin: top left;
    transform: translateX(${p.turn.width}px) rotate(90deg);`}
  background: var(--theme-background);
  color: var(--theme-text);
  overflow: hidden;
`;

const Toolbar = styled.header`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  border-bottom: 1px solid #1c2128;
  font-size: 14px;

  & a {
    color: var(--theme-accent);
    text-decoration: none;
  }
  & > strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  & > nav {
    display: flex;
    gap: 4px;
    margin-left: auto;
    overflow-x: auto;
    min-width: 0;
  }
`;

/** Shown while the screen is kept on (useWakeLock). */
const Awake = styled.span`
  flex: none;
  color: var(--theme-muted);
  font-size: 12px;
`;

const ToolButton = styled.button`
  padding: 4px 10px;
  border: 1px solid var(--theme-border);
  border-radius: 6px;
  background: var(--theme-panel);
  color: inherit;
  font: inherit;
  cursor: pointer;
  white-space: nowrap;

  &[aria-current="page"] {
    border-color: var(--theme-accent);
    color: var(--theme-accent);
  }
  &:disabled {
    opacity: 0.4;
    cursor: default;
  }
`;

const Strip = styled.div<{ tone: "error" | "warn" | "info" }>`
  padding: 6px 12px;
  font-size: 13px;
  background: ${(p) => (p.tone === "error" ? "#2a1515" : p.tone === "warn" ? "#2b2310" : "#11202f")};
  color: ${(p) => (p.tone === "error" ? "#ff9492" : p.tone === "warn" ? "#e3b341" : "#9ecbff")};

  & a {
    color: inherit;
  }
  & summary {
    cursor: pointer;
  }
`;

const Centered = styled.p`
  margin: auto;
  padding: 24px;
  color: var(--theme-muted);
  text-align: center;

  & a {
    color: var(--theme-accent);
  }
`;

/** The page index from the URL hash (`#flight` by id, or `#2` by number), so a reload stays on it. */
function pageIndexFromHash(hash: string, pageIds: string[]): number {
  const key = decodeURIComponent(hash.replace(/^#/, ""));
  if (!key) return 0;
  const byId = pageIds.indexOf(key);
  if (byId >= 0) return byId;
  const n = Number(key);
  return Number.isInteger(n) && n >= 1 && n <= pageIds.length ? n - 1 : 0;
}

interface PageTabProps {
  index: number;
  name: string;
  current: boolean;
  onSelect: (index: number) => void;
}

function PageTab({ index, name, current, onSelect }: PageTabProps) {
  const select = () => onSelect(index);
  return (
    <ToolButton type="button" aria-current={current ? "page" : undefined} onClick={select}>
      {name}
    </ToolButton>
  );
}

/** A layout, full screen and live (docs/PLAN.md 2.6). */
export function ViewerPage() {
  const { id = "" } = useParams();
  const { layout, warnings, status: layoutStatus, error } = useLayout(id);
  const telemetry = useHubTelemetry();
  const now = useNow(250);
  const viewport = useViewportSize();
  const fullscreen = useFullscreen();
  const touch = useCoarsePointer();
  const wakeLock = useWakeLock();
  // The layout keeps its orientation: locked in full screen where the browser can, else the page turns.
  useOrientationLock(layout?.target?.orientation, fullscreen.active);
  const rotated = needsRotation(layout?.target, viewport, touch);
  useScreenReport();
  useDocumentTitle(layout ? `${layout.name} – SC Data Tunnel` : "SC Data Tunnel – Viewer");

  const location = useLocation();
  const navigate = useNavigate();
  const pageIds = layout?.pages.map((p) => p.id) ?? [];
  const pageIndex = pageIndexFromHash(location.hash, pageIds);
  const page = layout?.pages[pageIndex];

  const goTo = (index: number) => {
    const target = pageIds[index];
    if (target !== undefined) void navigate({ hash: target }, { replace: true });
  };
  const step = (direction: 1 | -1) => goTo(Math.min(pageIds.length - 1, Math.max(0, pageIndex + direction)));
  const prev = () => step(-1);
  const next = () => step(1);

  const ctx: ValueContext = { sections: telemetry.sections, now };

  const [pending, setPending] = useState<Record<string, PendingPress>>({});
  const onPress = (widget: Widget) => {
    const started = startPending(widget, ctx);
    if (started) setPending((current) => ({ ...current, [widget.id]: started }));
  };

  // A press that didn't reach the game: no pending state (nothing will change in-game), a flash on
  // the widget and a short message saying why.
  const [rejected, setRejected] = useState<{ widgetId: string; text: string } | null>(null);
  // Each rejection is a new object, so a new one shows for the full time.
  useEffect(() => {
    if (!rejected) return;
    const timer = setTimeout(() => setRejected(null), REJECTION_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [rejected]);
  const onRejected = ({ widget, reason, detail }: RejectedPress) => {
    setPending((current) => {
      if (!(widget.id in current)) return current;
      const copy = { ...current };
      delete copy[widget.id];
      return copy;
    });
    setRejected({ widgetId: widget.id, text: rejectionMessage(reason, detail) });
  };

  const { connection } = useHub();
  const dispatcher = connection ? createHubDispatcher(connection, onRejected) : noInput;
  const layoutHasActions = layout ? hasActions(layout) : false;

  // Drop pending presses that are over, so they don't linger in state.
  useEffect(() => {
    if (!layout) return;
    const widgets = new Map(layout.pages.flatMap((p) => p.widgets).map((w) => [w.id, w]));
    const over = Object.entries(pending).filter(([wid, p]) => {
      const widget = widgets.get(wid);
      return !widget || isPendingOver(p, widget, ctx);
    });
    if (over.length > 0) {
      setPending((current) => {
        const copy = { ...current };
        for (const [wid] of over) delete copy[wid];
        return copy;
      });
    }
  }, [ctx, layout, pending]);

  const problem = connectionProblem(telemetry.hubState, telemetry.status, telemetry.frames, now);
  // "No data" is only information: whether presses can reach the game still matters.
  const keysProblem = problem && problem.tone !== "info" ? null : inputProblem(telemetry.status, layoutHasActions);
  const mismatch = layout?.target && aspectMismatch(rotated ? rotatedSize(viewport) : viewport, layout.target);

  return (
    <Screen turn={rotated ? viewport : null} data-rotated={rotated || undefined} style={themeVars(layout?.theme)}>
      <Toolbar>
        <Link to="/view" aria-label="All layouts">
          ←
        </Link>
        <strong>{layout?.name ?? id}</strong>
        {wakeLock.held && (
          <Awake role="img" aria-label="The screen stays on" title="The screen stays on">
            ☀
          </Awake>
        )}
        <Link to={`/edit/${encodeURIComponent(id)}`}>Edit</Link>
        {layout && layout.pages.length > 1 && (
          <nav aria-label="Pages">
            <ToolButton type="button" onClick={prev} disabled={pageIndex === 0} aria-label="Previous page">
              ‹
            </ToolButton>
            {layout.pages.map((p, i) => (
              <PageTab key={p.id} index={i} name={p.name} current={i === pageIndex} onSelect={goTo} />
            ))}
            <ToolButton type="button" onClick={next} disabled={pageIndex === layout.pages.length - 1} aria-label="Next page">
              ›
            </ToolButton>
          </nav>
        )}
        {fullscreen.supported && (
          <ToolButton type="button" onClick={fullscreen.toggle} style={layout && layout.pages.length > 1 ? undefined : { marginLeft: "auto" }}>
            {fullscreen.active ? "Exit full screen" : "Full screen"}
          </ToolButton>
        )}
      </Toolbar>

      {problem && (
        <Strip tone={problem.tone} role="status">
          {problem.text}
        </Strip>
      )}
      {rejected ? (
        <Strip tone="error" role="alert">
          {rejected.text}
        </Strip>
      ) : (
        keysProblem && (
          <Strip tone="warn" role="status">
            {keysProblem}
          </Strip>
        )
      )}
      {mismatch && layout?.target && (
        <Strip tone="info">
          Made for {layout.target.deviceName ?? "another screen"}, {layout.target.orientation} ({layout.target.width}×
          {layout.target.height}).
        </Strip>
      )}
      {warnings.length > 0 && (
        <Strip tone="warn">
          <details>
            <summary>
              {warnings.length} problem{warnings.length === 1 ? "" : "s"} in this layout
            </summary>
            <ul>
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </details>
        </Strip>
      )}

      {layoutStatus === "loading" && <Centered>Loading…</Centered>}
      {layoutStatus === "missing" && (
        <Centered>
          There is no layout “{id}”. <Link to="/view">All layouts</Link>
        </Centered>
      )}
      {layoutStatus === "deleted" && (
        <Centered>
          This layout was deleted. <Link to="/view">All layouts</Link>
        </Centered>
      )}
      {layoutStatus === "error" && !layout && <Centered>Could not load the layout ({error}).</Centered>}
      {layout && page && layoutStatus === "ready" && (
        <ViewerGrid layout={layout} page={page} ctx={ctx} pending={pending} rejectedId={rejected?.widgetId ?? null} dispatcher={dispatcher} onPress={onPress} onSwipe={step} rotated={rotated} />
      )}
    </Screen>
  );
}
