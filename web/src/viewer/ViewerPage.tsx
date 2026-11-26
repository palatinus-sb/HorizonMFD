import styled from "@emotion/styled";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { useHub, type HubState } from "../hub/HubProvider";
import { createHubDispatcher, noInput, type RejectedPress } from "../hub/InputDispatcher";
import { useHubTelemetry } from "../hub/useHubTelemetry";
import { useScreenReport } from "../hub/useScreenReport";
import { aspectMismatch, needsRotation, rotatedSize, type Size } from "../layout/fit";
import { isPendingOver, startPending, type PendingPress } from "../layout/states";
import type { Widget } from "../layout/types";
import type { ValueContext } from "../layout/values";
import type { Status } from "../types";
import { useDocumentTitle } from "../useDocumentTitle";
import { useNow } from "../useTelemetry";
import { hasActions, inputProblem, rejectionMessage } from "./inputStatus";
import { useCoarsePointer, useFullscreen, useOrientationLock, useViewportSize, useWakeLock } from "./useBrowserFeatures";
import { useLayout } from "./useLayouts";
import { ViewerGrid } from "./ViewerGrid";

/** No frame for this long while connected counts as stale data. */
const STALE_AFTER_MS = 5000;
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
  background: #0b0e12;
  color: #e6edf3;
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
    color: #58a6ff;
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

const ToolButton = styled.button`
  padding: 4px 10px;
  border: 1px solid #2a313b;
  border-radius: 6px;
  background: #161b22;
  color: inherit;
  font: inherit;
  cursor: pointer;
  white-space: nowrap;

  &[aria-current="page"] {
    border-color: #58a6ff;
    color: #58a6ff;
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
  color: #9aa5b1;
  text-align: center;

  & a {
    color: #58a6ff;
  }
`;

interface Problem {
  tone: "error" | "warn";
  text: ReactNode;
}

/** The connection problem to show, most basic first: PC unreachable, game not connected, data stale. */
function connectionProblem(hubState: HubState, status: Status | null, now: number): Problem | null {
  if (hubState === "unpaired") {
    return {
      tone: "error",
      text: (
        <>
          This device is not paired with the PC (any more). <a href="/pair">Pair it</a>
        </>
      ),
    };
  }
  if (hubState !== "open") return { tone: "error", text: "Can't reach the PC. Reconnecting…" };
  if (!status) return null;
  if (!status.connected) return { tone: "warn", text: "Star Citizen is not connected. Check the setup page on the PC." };
  const last = status.lastFrameAt ? Date.parse(status.lastFrameAt) : NaN;
  if (Number.isNaN(last)) return { tone: "warn", text: "Connected to the game, waiting for data (it starts after spawning)." };
  if (now - last > STALE_AFTER_MS) return { tone: "warn", text: `No data from the game for ${Math.round((now - last) / 1000)} s.` };
  return null;
}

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
  const select = useCallback(() => onSelect(index), [index, onSelect]);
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
  useWakeLock();
  // The layout keeps its orientation: locked in full screen where the browser can, else the page turns.
  useOrientationLock(layout?.target?.orientation, fullscreen.active);
  const rotated = needsRotation(layout?.target, viewport, touch);
  useScreenReport();
  useDocumentTitle(layout ? `${layout.name} – SC Data Tunnel` : "SC Data Tunnel – Viewer");

  const location = useLocation();
  const navigate = useNavigate();
  const pageIds = useMemo(() => layout?.pages.map((p) => p.id) ?? [], [layout]);
  const pageIndex = pageIndexFromHash(location.hash, pageIds);
  const page = layout?.pages[pageIndex];

  const goTo = useCallback(
    (index: number) => {
      const target = pageIds[index];
      if (target !== undefined) void navigate({ hash: target }, { replace: true });
    },
    [navigate, pageIds],
  );
  const step = useCallback(
    (direction: 1 | -1) => goTo(Math.min(pageIds.length - 1, Math.max(0, pageIndex + direction))),
    [goTo, pageIds.length, pageIndex],
  );
  const prev = useCallback(() => step(-1), [step]);
  const next = useCallback(() => step(1), [step]);

  const ctx = useMemo<ValueContext>(() => ({ sections: telemetry.sections, now }), [telemetry.sections, now]);
  const ctxRef = useRef(ctx);
  useEffect(() => {
    ctxRef.current = ctx;
  }, [ctx]);

  const [pending, setPending] = useState<Record<string, PendingPress>>({});
  const onPress = useCallback((widget: Widget) => {
    const started = startPending(widget, ctxRef.current);
    if (started) setPending((current) => ({ ...current, [widget.id]: started }));
  }, []);

  // A press that didn't reach the game: no pending state (nothing will change in-game), a flash on
  // the widget and a short message saying why.
  const [rejected, setRejected] = useState<{ widgetId: string; text: string } | null>(null);
  const rejectedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(rejectedTimer.current), []);
  const onRejected = useCallback(({ widget, reason, detail }: RejectedPress) => {
    setPending((current) => {
      if (!(widget.id in current)) return current;
      const copy = { ...current };
      delete copy[widget.id];
      return copy;
    });
    setRejected({ widgetId: widget.id, text: rejectionMessage(reason, detail) });
    clearTimeout(rejectedTimer.current);
    rejectedTimer.current = setTimeout(() => setRejected(null), REJECTION_SHOWN_MS);
  }, []);

  const { connection } = useHub();
  const dispatcher = useMemo(() => (connection ? createHubDispatcher(connection, onRejected) : noInput), [connection, onRejected]);
  const layoutHasActions = useMemo(() => (layout ? hasActions(layout) : false), [layout]);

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

  const problem = connectionProblem(telemetry.hubState, telemetry.status, now);
  const keysProblem = problem ? null : inputProblem(telemetry.status, layoutHasActions);
  const mismatch = layout?.target && aspectMismatch(rotated ? rotatedSize(viewport) : viewport, layout.target);

  return (
    <Screen turn={rotated ? viewport : null} data-rotated={rotated || undefined}>
      <Toolbar>
        <Link to="/view" aria-label="All layouts">
          ←
        </Link>
        <strong>{layout?.name ?? id}</strong>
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
