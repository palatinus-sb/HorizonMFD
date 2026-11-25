import styled from "@emotion/styled";
import { Link } from "react-router";
import type { Status } from "../types";
import { formatAge, type StreamState } from "../useTelemetry";

const Bar = styled.header`
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 20px;
  padding: 10px 16px;
  background: #161b22;
  border-bottom: 1px solid #2a313b;
`;

const Title = styled.h1`
  margin: 0;
  font-size: 16px;
  font-weight: 600;
`;

const Item = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #9aa5b1;

  & > strong {
    color: #d7dde4;
    font-weight: 500;
  }
`;

const Dot = styled.span<{ tone: string }>`
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: ${(p) => p.tone};
  box-shadow: 0 0 6px ${(p) => p.tone};
`;

const ErrorText = styled.span`
  color: #f0883e;
  font-family: ui-monospace, Consolas, monospace;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 60ch;
`;

const SetupLink = styled(Link)`
  color: #58a6ff;
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;

const PauseButton = styled.button<{ active: boolean }>`
  margin-left: auto;
  padding: 4px 12px;
  border-radius: 6px;
  border: 1px solid ${(p) => (p.active ? "#d29922" : "#3a434f")};
  background: ${(p) => (p.active ? "#3b2e0a" : "#21262d")};
  color: inherit;
  cursor: pointer;

  &:hover {
    border-color: #6e7681;
  }
`;

interface Props {
  status: Status | null;
  streamState: StreamState;
  paused: boolean;
  onTogglePause: () => void;
  now: number;
}

export function StatusBar({ status, streamState, paused, onTogglePause, now }: Props) {
  const serverReachable = streamState === "open";
  const gameConnected = serverReachable && !!status?.connected;

  const dotColor = !serverReachable ? "#f85149" : gameConnected ? "#3fb950" : "#d29922";
  const label = !serverReachable
    ? streamState === "connecting"
      ? "Server unreachable — reconnecting…"
      : "Server unreachable"
    : gameConnected
      ? "Streaming"
      : "Waiting for game";

  return (
    <Bar>
      <Title>SC Data Tunnel</Title>
      <Item>
        <Dot tone={dotColor} />
        <strong>{label}</strong>
      </Item>
      {status && (
        <>
          <Item>
            gRPC <strong>{status.grpcAddress}</strong>
          </Item>
          <Item>
            frames <strong>{status.framesReceived.toLocaleString()}</strong>
          </Item>
          <Item>
            last frame <strong>{formatAge(status.lastFrameAt, now)}</strong>
          </Item>
          {!status.connected && status.lastError && <ErrorText title={status.lastError}>{status.lastError}</ErrorText>}
        </>
      )}
      {serverReachable && !gameConnected && <SetupLink to="/setup">Not connecting? Check the game setup →</SetupLink>}
      <PauseButton type="button" active={paused} onClick={onTogglePause}>
        {paused ? "▶ Resume" : "⏸ Pause"}
      </PauseButton>
    </Bar>
  );
}
