import styled from "@emotion/styled";
import { PauseOutlined, CaretRightOutlined } from "@ant-design/icons";
import { Badge, Button, Typography } from "antd";
import type { ReactNode } from "react";
import { Link } from "react-router";
import type { Status } from "../types";
import { formatAge, type StreamState } from "../useTelemetry";

// Between the app header and the scrolling page (AppShell's subheader), so it stays in view without being sticky.
const Bar = styled.div`
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 20px;
  padding: 8px 16px;
  background: var(--ant-color-bg-container);
  border-bottom: 1px solid var(--ant-color-border);
`;

const ErrorText = styled(Typography.Text)`
  && {
    max-width: 60ch;
    font-family: ui-monospace, Consolas, monospace;
    font-size: 12px;
  }
`;

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Typography.Text type="secondary">
      {label} <Typography.Text strong>{children}</Typography.Text>
    </Typography.Text>
  );
}

interface Props {
  status: Status | null;
  streamState: StreamState;
  paused: boolean;
  onTogglePause: () => void;
  now: number;
}

/** The debug page's live line under the app header: the connection, the stream's numbers, and pausing. */
export function StatusBar({ status, streamState, paused, onTogglePause, now }: Props) {
  const serverReachable = streamState === "open";
  const gameConnected = serverReachable && !!status?.connected;

  const tone = !serverReachable ? "error" : gameConnected ? "success" : "warning";
  const label = !serverReachable
    ? streamState === "connecting"
      ? "Server unreachable — reconnecting…"
      : "Server unreachable"
    : gameConnected
      ? "Streaming"
      : "Waiting for game";

  return (
    <Bar>
      <Badge status={tone} text={<Typography.Text strong>{label}</Typography.Text>} />
      {status && (
        <>
          <Item label="gRPC">{status.grpcAddress}</Item>
          <Item label="frames">{status.framesReceived.toLocaleString()}</Item>
          <Item label="last frame">{formatAge(status.lastFrameAt, now)}</Item>
          {!status.connected && status.lastError && (
            <ErrorText type="warning" ellipsis={{ tooltip: status.lastError }}>
              {status.lastError}
            </ErrorText>
          )}
        </>
      )}
      {serverReachable && !gameConnected && <Link to="/setup">Not connecting? Check the game setup →</Link>}
      <Button
        style={{ marginLeft: "auto" }}
        type={paused ? "primary" : "default"}
        icon={paused ? <CaretRightOutlined /> : <PauseOutlined />}
        onClick={onTogglePause}
      >
        {paused ? "Resume" : "Pause"}
      </Button>
    </Bar>
  );
}
