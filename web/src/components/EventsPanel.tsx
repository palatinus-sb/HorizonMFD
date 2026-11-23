import styled from "@emotion/styled";
import { memo, useCallback, useMemo } from "react";
import type { BufferedEvent } from "../types";
import { Card } from "./Card";
import { JsonBlock, Muted } from "./JsonBlock";

const List = styled.ol<{ fullscreen: boolean }>`
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: ${(p) => (p.fullscreen ? "none" : "480px")};
  flex: ${(p) => (p.fullscreen ? "1" : "initial")};
  overflow: auto;
`;

const Row = styled.li`
  border-bottom: 1px solid #21262d;

  &:last-child {
    border-bottom: none;
  }
`;

const Time = styled.div`
  padding: 6px 12px 0;
  font-size: 11px;
  color: #6e7681;
`;

const EventJson = styled(JsonBlock)`
  background: transparent;
  max-height: none;
  padding-top: 4px;
`;

interface Props {
  name: string;
  events: BufferedEvent[];
  fullscreen: boolean;
  onToggleFullscreen: (name: string) => void;
}

export const EventsPanel = memo(function EventsPanel({ name, events, fullscreen, onToggleFullscreen }: Props) {
  const newestFirst = useMemo(() => [...events].reverse(), [events]);
  const toggleFullscreen = useCallback(() => onToggleFullscreen(name), [onToggleFullscreen, name]);

  return (
    <Card
      title={name}
      meta={`${events.length} buffered`}
      fullscreen={fullscreen}
      onToggleFullscreen={toggleFullscreen}
    >
      {newestFirst.length === 0 ? (
        <Muted>No events yet.</Muted>
      ) : (
        <List fullscreen={fullscreen}>
          {newestFirst.map((e) => (
            <Row key={e.seq}>
              <Time>
                #{e.seq} · {new Date(e.receivedAt).toLocaleTimeString()}
              </Time>
              <EventJson fullscreen={fullscreen}>{JSON.stringify(e.event, null, 2)}</EventJson>
            </Row>
          ))}
        </List>
      )}
    </Card>
  );
});
