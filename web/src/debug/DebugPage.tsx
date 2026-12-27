import styled from "@emotion/styled";
import { useEffect, useEffectEvent, useState } from "react";
import { EventsPanel } from "../components/EventsPanel";
import { SectionCard } from "../components/SectionCard";
import { StatusBar } from "../components/StatusBar";
import { AppShell } from "../ui/AppShell";
import { useDocumentTitle } from "../useDocumentTitle";
import { useNow, useTelemetry } from "../useTelemetry";
import { useHiddenSections } from "./hiddenSections";

const EVENTS = "events";

const Main = styled.div<{ fullscreen: boolean }>`
  display: grid;
  grid-template-columns: ${(p) => (p.fullscreen ? "1fr" : "repeat(auto-fill, minmax(360px, 1fr))")};
  align-items: start;
  gap: 12px;
  padding: 0;
`;

const Empty = styled.p`
  grid-column: 1 / -1;
  color: var(--ant-color-text-tertiary);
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

  const exit = () => {
    if (!window.location.hash) return;
    history.pushState(null, "", window.location.pathname + window.location.search);
    setFullscreen(null);
  };

  const toggle = (name: string) => {
    if (readHash() === name) exit();
    else window.location.hash = encodeURIComponent(name); // fires hashchange
  };

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === "Escape") exit();
  });
  useEffect(() => {
    if (!fullscreen) return;
    const listener = (e: KeyboardEvent) => onKeyDown(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [fullscreen]);

  return { fullscreen, toggle };
}

export function DebugPage() {
  useDocumentTitle("HorizonMFD – Debug");
  const { status, sections, events, streamState, paused, togglePause } = useTelemetry();
  const now = useNow(500);
  const { fullscreen, toggle: toggleFullscreen } = useFullscreenSection();

  const { hidden, hide, setHidden, showAll } = useHiddenSections();

  const sectionNames = Object.keys(sections);

  // Only honour the hash once we know the section exists; otherwise show the normal grid.
  // A hidden section asked for by the hash is still shown: hiding only applies to the grid.
  const active = fullscreen !== null && (fullscreen === EVENTS || fullscreen in sections) ? fullscreen : null;
  const visibleSections =
    active === null ? sectionNames.filter((n) => !hidden.has(n)) : sectionNames.filter((n) => n === active);
  const showEvents = status !== null && (active === null ? !hidden.has(EVENTS) : active === EVENTS);
  const allHidden = status !== null && visibleSections.length === 0 && !showEvents;

  return (
    <AppShell
      wide
      subheader={
        <StatusBar
          status={status}
          streamState={streamState}
          paused={paused}
          onTogglePause={togglePause}
          now={now}
          hiding={{ sections: [...sectionNames, EVENTS], hidden, onSetHidden: setHidden, onShowAll: showAll }}
        />
      }
    >
      <Main fullscreen={active !== null}>
        {status === null && <Empty>Connecting to the server…</Empty>}
        {allHidden && <Empty>All sections are hidden — show them again from Hidden in the bar above.</Empty>}
        {visibleSections.map((name) => (
          <SectionCard
            key={name}
            name={name}
            section={sections[name]}
            now={now}
            fullscreen={active === name}
            onToggleFullscreen={toggleFullscreen}
            onHide={hide}
          />
        ))}
        {showEvents && (
          <EventsPanel
            name={EVENTS}
            events={events}
            fullscreen={active === EVENTS}
            onToggleFullscreen={toggleFullscreen}
            onHide={hide}
          />
        )}
      </Main>
    </AppShell>
  );
}
