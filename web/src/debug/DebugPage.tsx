import styled from "@emotion/styled";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EventsPanel } from "../components/EventsPanel";
import { SectionCard } from "../components/SectionCard";
import { StatusBar } from "../components/StatusBar";
import { useDocumentTitle } from "../useDocumentTitle";
import { useNow, useTelemetry } from "../useTelemetry";

const EVENTS = "events";

const Main = styled.main<{ fullscreen: boolean }>`
  display: grid;
  grid-template-columns: ${(p) => (p.fullscreen ? "1fr" : "repeat(auto-fill, minmax(360px, 1fr))")};
  align-items: start;
  gap: 12px;
  padding: 12px 16px ${(p) => (p.fullscreen ? "12px" : "24px")};
`;

const Empty = styled.p`
  grid-column: 1 / -1;
  color: #6e7681;
`;

function readHash(): string | null {
  const raw = window.location.hash.slice(1);
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

/** Fullscreen section, mirrored in the URL hash (#vehicle) so reloads and back/forward work. */
function useFullscreenSection() {
  const [fullscreen, setFullscreen] = useState<string | null>(readHash);

  useEffect(() => {
    const onHashChange = () => setFullscreen(readHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const exit = useCallback(() => {
    if (!window.location.hash) return;
    history.pushState(null, "", window.location.pathname + window.location.search);
    setFullscreen(null);
  }, []);

  const toggle = useCallback(
    (name: string) => {
      if (readHash() === name) exit();
      else window.location.hash = encodeURIComponent(name); // fires hashchange
    },
    [exit],
  );

  useEffect(() => {
    if (!fullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") exit();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fullscreen, exit]);

  return { fullscreen, toggle };
}

export function DebugPage() {
  useDocumentTitle("SC Data Tunnel – Debug");
  const { status, sections, events, streamState, paused, togglePause } = useTelemetry();
  const now = useNow(500);
  const { fullscreen, toggle: toggleFullscreen } = useFullscreenSection();

  const sectionNames = useMemo(() => Object.keys(sections), [sections]);

  // Only honour the hash once we know the section exists; otherwise show the normal grid.
  const active = fullscreen !== null && (fullscreen === EVENTS || fullscreen in sections) ? fullscreen : null;
  const visibleSections = active === null ? sectionNames : sectionNames.filter((n) => n === active);
  const showEvents = status !== null && (active === null || active === EVENTS);

  return (
    <>
      <StatusBar status={status} streamState={streamState} paused={paused} onTogglePause={togglePause} now={now} />
      <Main fullscreen={active !== null}>
        {status === null && <Empty>Connecting to the server…</Empty>}
        {visibleSections.map((name) => (
          <SectionCard
            key={name}
            name={name}
            section={sections[name]}
            now={now}
            fullscreen={active === name}
            onToggleFullscreen={toggleFullscreen}
          />
        ))}
        {showEvents && (
          <EventsPanel
            name={EVENTS}
            events={events}
            fullscreen={active === EVENTS}
            onToggleFullscreen={toggleFullscreen}
          />
        )}
      </Main>
    </>
  );
}
