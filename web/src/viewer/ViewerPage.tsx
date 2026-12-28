import { keyframes } from "@emotion/react";
import styled from "@emotion/styled";
import { ArrowLeftOutlined, EditOutlined, FullscreenExitOutlined, FullscreenOutlined, LeftOutlined, RightOutlined } from "@ant-design/icons";
import { Button, ConfigProvider, Result, Segmented, Spin, Tooltip } from "antd";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { useHub, useHubEvent } from "../hub/HubProvider";
import { createHubDispatcher, noInput, WaitingPresses, type PressOutcome, type RejectedPress } from "../hub/InputDispatcher";
import { useHubTelemetry } from "../hub/useHubTelemetry";
import { screenSize, useScreenReport } from "../hub/useScreenReport";
import { madeForAnother, needsRotation, VIEWER_TOOLBAR_HEIGHT, type Size } from "../layout/fit";
import type { PendingPress } from "../widgets/kind";
import { actionOf, isOn, isPendingOver, startPending } from "../widgets/registry";
import { matchingPages, pageToSwitchTo } from "../layout/pageSwitch";
import { effectiveTheme } from "../layout/presets";
import { layoutFontVars } from "../layout/fonts";
import { themeVars } from "../layout/theme";
import type { Widget } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { antThemeFor, pageNavTheme } from "../ui/layoutTheme";
import { LinkButton } from "../ui/LinkButton";
import { problemNotice, useNotice, useNotices } from "../ui/notices";
import { NoticeIndicator } from "../ui/NoticeIndicator";
import { useClientKind, usePairStatus } from "../ui/useClientKind";
import { useDocumentTitle } from "../useDocumentTitle";
import { useNow } from "../useTelemetry";
import { connectionProblem } from "./connectionProblem";
import { focusState, hasKeyActions, inputProblem, rejectionMessage } from "./inputStatus";
import { pageIndexFromHash } from "./pageHash";
import { useCoarsePointer, useFullscreen, useOrientationLock, useViewportSize, useWakeLock } from "./useBrowserFeatures";
import { useLayout } from "./useLayouts";
import { ViewerGrid, type ArmedButton } from "./ViewerGrid";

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

/** Its height is fixed (VIEWER_TOOLBAR_HEIGHT): layouts are fitted to the space under it (layout/fit.ts). */
const Toolbar = styled.header<{ touch: boolean }>`
  flex: none;
  display: flex;
  align-items: center;
  gap: ${(p) => (p.touch ? 12 : 10)}px;
  box-sizing: border-box;
  height: ${VIEWER_TOOLBAR_HEIGHT}px;
  padding: 0 ${(p) => (p.touch ? 8 : 10)}px;
  border-bottom: 1px solid var(--theme-frame);
  font-size: ${(p) => (p.touch ? 16 : 14)}px;

  & > strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  & > nav {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-left: auto;
    overflow-x: auto;
    min-width: 0;
  }
`;

const flash = keyframes`
  50% { opacity: 0.25; }
`;

/**
 * A status pill in the toolbar, colored by `data-tone`: success (SC focused), warning (SC not focused,
 * presses paused) or info (the screen is kept on).
 */
const Pill = styled.span`
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border: 1px solid currentColor;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  line-height: 18px;
  white-space: nowrap;

  &::before {
    content: "";
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: currentColor;
  }
  &[data-tone="success"] {
    color: var(--theme-success);
  }
  &[data-tone="warning"] {
    color: var(--theme-processing);
  }
  &[data-tone="info"] {
    color: var(--theme-standby);
  }
  /* A press was refused because the game isn't focused: the indicator says so instead of a message. */
  &[data-flash="true"] {
    animation: ${flash} 0.3s steps(1) 4;
  }
`;

const Centered = styled.div`
  margin: auto;
  padding: 24px;
`;

/** A layout, full screen and live. */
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
  useDocumentTitle(layout ? `${layout.name} – HorizonMFD` : "HorizonMFD – Viewer");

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

  const ctx: ValueContext = { sections: telemetry.sections, now, values: layout?.namedValues };
  const theme = effectiveTheme(layout, ctx);

  const [pending, setPending] = useState<Record<string, PendingPress>>({});
  const startWaiting = (widget: Widget, part: number) => {
    const started = startPending(widget, ctx, part);
    if (started) setPending((current) => ({ ...current, [widget.id]: started }));
  };
  const onPress = (widget: Widget, part: number) => {
    const action = actionOf(widget, part);
    // Nothing is sent before it's confirmed: the outcome starts it.
    if (action?.kind !== "scAction" || !action.confirm) startWaiting(widget, part);
  };

  // A press that didn't reach the game: no pending state (nothing will change in-game), a flash on
  // the widget and a short message saying why.
  // `quiet`: refused because the game isn't focused, which the toolbar's indicator shows (no message).
  const [rejected, setRejected] = useState<{ widgetId: string; text: string; quiet: boolean; tone: "error" | "warning"; count: number } | null>(null);
  // Each rejection is a new object, so a new one shows for the full time.
  useEffect(() => {
    if (!rejected) return;
    const timer = setTimeout(() => setRejected(null), REJECTION_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [rejected]);

  const { connection } = useHub();
  const layoutHasKeys = layout ? hasKeyActions(layout) : false;
  const problem = connectionProblem(telemetry.hubState, telemetry.status, telemetry.frames, now);
  const connected = !problem || problem.tone === "info";
  const focus = connected ? focusState(telemetry.status, layoutHasKeys) : null;
  const focusShown = focus !== null;

  const onRejected = ({ widget, reason, detail }: RejectedPress) => {
    setPending((current) => {
      if (!(widget.id in current)) return current;
      const copy = { ...current };
      delete copy[widget.id];
      return copy;
    });
    // The count restarts the indicator's flash when another press is refused while it shows.
    const quiet = reason === "notFocused" && focusShown;
    // Letting go early is the user's choice, not a fault.
    const tone = quiet || reason === "notHeld" ? "warning" : "error";
    setRejected((last) => ({ widgetId: widget.id, text: rejectionMessage(reason, detail), quiet, tone, count: (last?.count ?? 0) + 1 }));
  };

  // Game actions: what became of a press comes later. A button that asks for a second tap is armed until then.
  const [waiting] = useState(() => new WaitingPresses());
  const [armed, setArmed] = useState<ArmedButton[]>([]);
  useHubEvent<PressOutcome>("pressResult", ({ pressId, ok, reason, detail, armedMs }) => {
    const press = waiting.take(pressId);
    if (!press) return;
    const { widget, part } = press;
    const others = (list: ArmedButton[]) => list.filter((a) => (a.widgetId !== widget.id || a.part !== part) && a.until > Date.now());
    if (!ok) {
      onRejected({ widget, reason: reason ?? "actionFailed", detail: detail ?? undefined });
      return;
    }
    if (armedMs) {
      setArmed((current) => [...others(current), { widgetId: widget.id, part, until: Date.now() + armedMs }]);
      return;
    }
    setArmed(others);
    const action = actionOf(widget, part);
    if (action?.kind === "scAction" && action.confirm) startWaiting(widget, part);
  });

  const dispatcher = connection ? createHubDispatcher(connection, id, onRejected, waiting, (widget, part) => isOn(widget, part, ctx)) : noInput;

  // Drop pending presses that are over, so they don't linger in state.
  const dropOver = useEffectEvent(() => {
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
  });
  useEffect(() => dropOver(), [telemetry.sections, now, layout, pending]);

  // Pages with a `showWhen` come up when it turns true: only then, so they can still be left by hand.
  // The pages that matched last time, for the layout they belong to.
  const matched = useRef<{ layoutId: string; pages: Set<string> } | null>(null);
  const switchPage = useEffectEvent(() => {
    // Until telemetry comes nothing matches: the first look is at real data, so a reload keeps its page.
    if (!layout || layoutStatus !== "ready" || Object.keys(ctx.sections).length === 0) return;
    const now = matchingPages(layout.pages, ctx);
    const known = matched.current?.layoutId === layout.id ? matched.current.pages : null;
    matched.current = { layoutId: layout.id, pages: now };
    // A page named in the URL (a reload, a link) stays: what already matches isn't new.
    const before = known ?? (location.hash.length > 1 ? now : null);
    const target = pageToSwitchTo(layout.pages, before, now);
    if (target !== undefined && target !== page?.id) void navigate({ hash: target }, { replace: true });
  });
  useEffect(() => switchPage(), [telemetry.sections, now, layout, layoutStatus]);

  // "No data" is only information: whether presses can reach the game still matters.
  const keysProblem = connected ? inputProblem(telemetry.status, layoutHasKeys) : null;
  // On the device it was made for, the layout only letterboxes while browser bars take some of it: no note then.
  const pairing = usePairStatus();
  const mismatch = pairing !== null && madeForAnother(layout?.target, screenSize(), pairing.deviceId);

  const local = useClientKind() === "local";

  // Messages float over the grid instead of pushing it down. They render inside the screen, so they turn with it, and
  // under the layout's theme.
  const screen = useRef<HTMLDivElement>(null);
  const [notices, noticeHolder] = useNotices({ top: VIEWER_TOOLBAR_HEIGHT + 8, container: () => screen.current });
  useNotice(notices, "viewer-connection", problemNotice(problem));
  useNotice(
    notices,
    "viewer-keys",
    rejected && !rejected.quiet ? { tone: rejected.tone, title: rejected.text } : keysProblem ? { tone: "warning", title: keysProblem } : null,
  );
  useNotice(
    notices,
    "viewer-target",
    mismatch && layout?.target
      ? {
          tone: "info",
          title: `Made for ${layout.target.deviceName ?? "another screen"}, ${layout.target.orientation} (${layout.target.width}×${layout.target.height}).`,
          // Only a note: it goes by itself rather than covering widgets.
          duration: 6,
        }
      : null,
  );
  useNotice(
    notices,
    "viewer-warnings",
    warnings.length > 0
      ? {
          tone: "warning",
          title: `${warnings.length} problem${warnings.length === 1 ? "" : "s"} in this layout`,
          description: (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ),
          sig: warnings.join("|"),
        }
      : null,
  );
  const multiPage = !!layout && layout.pages.length > 1;

  return (
    // The viewer's own controls take the layout's colors; the widgets use its --theme-* variables directly.
    <ConfigProvider theme={antThemeFor(theme)}>
      <Screen ref={screen} turn={rotated ? viewport : null} data-rotated={rotated || undefined} style={{ ...themeVars(theme), ...layoutFontVars(layout?.font) }}>
        {/* On a touch screen, finger-sized buttons (40 px, the toolbar keeps its height). */}
        <ConfigProvider componentSize={touch ? "large" : "middle"}>
        <Toolbar touch={touch}>
          <LinkButton type="text" icon={<ArrowLeftOutlined />} to="/view" aria-label="All layouts" />
          <strong>{layout?.name ?? id}</strong>
          {wakeLock.held && (
            <Tooltip title="The screen stays on while this page is open.">
              <Pill data-tone="info" role="status">
                Screen on
              </Pill>
            </Tooltip>
          )}
          {focus && (
            <Tooltip title={focus === "focused" ? "Star Citizen is the focused window on the PC: key presses go through." : "Star Citizen isn't the focused window on the PC: key presses are paused."}>
              <Pill key={rejected?.quiet ? rejected.count : "focus"} data-tone={focus === "focused" ? "success" : "warning"} data-flash={rejected?.quiet || undefined} role="status">
                {focus === "focused" ? "SC" : "SC not focused"}
              </Pill>
            </Tooltip>
          )}
          {local && (
            <LinkButton type="link" icon={<EditOutlined />} to={`/edit/${encodeURIComponent(id)}`}>
              Edit
            </LinkButton>
          )}
          {layout && multiPage && (
            <ConfigProvider theme={pageNavTheme(theme)}>
              <nav aria-label="Pages">
                <Button icon={<LeftOutlined />} onClick={prev} disabled={pageIndex === 0} aria-label="Previous page" />
                <Segmented
                  value={pageIndex}
                  onChange={goTo}
                  options={layout.pages.map((p, i) => ({ value: i, label: p.name }))}
                />
                <Button icon={<RightOutlined />} onClick={next} disabled={pageIndex === layout.pages.length - 1} aria-label="Next page" />
              </nav>
            </ConfigProvider>
          )}
          {fullscreen.supported && (
            <Tooltip title={fullscreen.active ? "Exit full screen" : "Full screen"}>
              <Button
                icon={fullscreen.active ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
                onClick={fullscreen.toggle}
                aria-label={fullscreen.active ? "Exit full screen" : "Full screen"}
                style={multiPage ? undefined : { marginLeft: "auto" }}
              />
            </Tooltip>
          )}
          <NoticeIndicator />
        </Toolbar>
        </ConfigProvider>
        {noticeHolder}

        {layoutStatus === "loading" && (
          <Centered>
            <Spin />
          </Centered>
        )}
        {(layoutStatus === "missing" || layoutStatus === "deleted") && (
          <Centered>
            <Result
              status="warning"
              title={layoutStatus === "missing" ? `There is no layout “${id}”.` : "This layout was deleted."}
              extra={<LinkButton to="/view">All layouts</LinkButton>}
            />
          </Centered>
        )}
        {layoutStatus === "error" && !layout && (
          <Centered>
            <Result status="error" title="Could not load the layout" subTitle={error} />
          </Centered>
        )}
        {layout && page && layoutStatus === "ready" && (
          <ViewerGrid layout={layout} page={page} ctx={ctx} pending={pending} rejectedId={rejected?.widgetId ?? null} rejectedTone={rejected?.tone ?? "error"} armed={armed.filter((a) => a.until > now)} dispatcher={dispatcher} onPress={onPress} onSwipe={step} rotated={rotated} />
        )}
      </Screen>
    </ConfigProvider>
  );
}
