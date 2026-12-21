import styled from "@emotion/styled";
import { CaretRightOutlined, EyeInvisibleOutlined, PauseOutlined } from "@ant-design/icons";
import { Badge, Button, Checkbox, Dropdown, Typography, type MenuProps } from "antd";
import { useState, type ReactNode } from "react";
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

const Actions = styled.div`
  display: flex;
  gap: 8px;
  margin-left: auto;
`;

// The checkbox only shows the state; the menu item takes the click.
const ItemCheckbox = styled(Checkbox)`
  pointer-events: none;
`;

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Typography.Text type="secondary">
      {label} <Typography.Text strong>{children}</Typography.Text>
    </Typography.Text>
  );
}

const SHOW_ALL = "\u0000show-all";

interface HiddenMenuProps {
  sections: string[];
  hidden: ReadonlySet<string>;
  onSetHidden: (name: string, hidden: boolean) => void;
  onShowAll: () => void;
}

/** "Hidden (n)": a checklist of the sections, ticked when shown; stays open while ticking. */
function HiddenMenu({ sections, hidden, onSetHidden, onShowAll }: HiddenMenuProps) {
  const [open, setOpen] = useState(false);
  // Hidden names with no live section yet are listed too, so they can be shown again.
  const names = [...new Set([...sections, ...hidden])].sort((a, b) => a.localeCompare(b));

  const items: MenuProps["items"] = [
    ...names.map((name) => ({
      key: name,
      label: (
        <ItemCheckbox checked={!hidden.has(name)} tabIndex={-1}>
          {name}
        </ItemCheckbox>
      ),
    })),
    { type: "divider" as const },
    { key: SHOW_ALL, label: "Show all" },
  ];

  const onClick: MenuProps["onClick"] = ({ key }) => {
    if (key === SHOW_ALL) {
      onShowAll();
      setOpen(false);
    } else {
      onSetHidden(key, !hidden.has(key));
    }
  };

  return (
    <Dropdown
      trigger={["click"]}
      open={open}
      onOpenChange={(next, info) => {
        if (info.source === "trigger") setOpen(next);
      }}
      menu={{ items, onClick }}
    >
      <Button icon={<EyeInvisibleOutlined />}>Hidden ({hidden.size})</Button>
    </Dropdown>
  );
}

interface Props {
  status: Status | null;
  streamState: StreamState;
  paused: boolean;
  onTogglePause: () => void;
  now: number;
  /** Hiding sections: with all four given, a "Hidden (n)" menu appears while any section is hidden. */
  hiding?: HiddenMenuProps;
}

/** The debug page's live line under the app header: the connection, the stream's numbers, hidden sections and pausing. */
export function StatusBar({ status, streamState, paused, onTogglePause, now, hiding }: Props) {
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
      <Actions>
        {hiding && hiding.hidden.size > 0 && <HiddenMenu {...hiding} />}
        <Button
          type={paused ? "primary" : "default"}
          icon={paused ? <CaretRightOutlined /> : <PauseOutlined />}
          onClick={onTogglePause}
        >
          {paused ? "Resume" : "Pause"}
        </Button>
      </Actions>
    </Bar>
  );
}
