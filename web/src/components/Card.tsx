import styled from "@emotion/styled";
import { CaretDownOutlined, CaretRightOutlined, CloseOutlined, EyeInvisibleOutlined, FullscreenOutlined } from "@ant-design/icons";
import { Button, Card as AntCard, Tooltip, Typography } from "antd";
import { useState, type ReactNode } from "react";

const Wrapper = styled(AntCard, { shouldForwardProp: (p) => p !== "fullscreen" })<{ fullscreen: boolean }>`
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  ${(p) => (p.fullscreen ? "height: calc(100vh - 150px);" : "")}

  & > .ant-card-head {
    padding: 0 4px 0 0;
    min-height: 40px;
  }
  & > .ant-card-body {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    padding: 0;
  }
`;

const Toggle = styled(Button)`
  && {
    justify-content: flex-start;
    width: 100%;
    height: 40px;
    border-radius: 0;
    font-weight: 600;
  }
`;

interface Props {
  title: string;
  meta?: ReactNode;
  metaWarn?: boolean;
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
  /** Shows a hide button (not while fullscreen). */
  onHide?: () => void;
  children: ReactNode;
}

/** Panel used for each telemetry section: collapsible, optionally fullscreen or hidden. */
export function Card({ title, meta, metaWarn, fullscreen = false, onToggleFullscreen, onHide, children }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const toggle = () => setCollapsed((c) => !c);
  const open = fullscreen || !collapsed;

  return (
    <Wrapper
      size="small"
      fullscreen={fullscreen}
      title={
        <Toggle
          type="text"
          onClick={toggle}
          disabled={fullscreen}
          aria-expanded={open}
          icon={fullscreen ? undefined : open ? <CaretDownOutlined /> : <CaretRightOutlined />}
        >
          {title}
        </Toggle>
      }
      extra={
        <>
          {meta && (
            <Typography.Text type={metaWarn ? "warning" : "secondary"} style={{ fontSize: 12, marginRight: 4 }}>
              {meta}
            </Typography.Text>
          )}
          {onHide && !fullscreen && (
            <Tooltip title="Hide section">
              <Button type="text" onClick={onHide} aria-label={`Hide ${title}`} icon={<EyeInvisibleOutlined />} />
            </Tooltip>
          )}
          {onToggleFullscreen && (
            <Tooltip title={fullscreen ? "Exit fullscreen (Esc)" : "Fullscreen"}>
              <Button
                type="text"
                onClick={onToggleFullscreen}
                aria-label={fullscreen ? "Exit fullscreen" : `Show ${title} fullscreen`}
                icon={fullscreen ? <CloseOutlined /> : <FullscreenOutlined />}
              />
            </Tooltip>
          )}
        </>
      }
    >
      {open && children}
    </Wrapper>
  );
}
