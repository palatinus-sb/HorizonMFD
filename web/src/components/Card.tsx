import styled from "@emotion/styled";
import { useCallback, useState, type ReactNode } from "react";

const Wrapper = styled.section<{ fullscreen?: boolean }>`
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid #2a313b;
  border-radius: 8px;
  background: #161b22;
  overflow: hidden;
  ${(p) => (p.fullscreen ? "height: calc(100vh - 90px);" : "")}
`;

const Header = styled.div`
  display: flex;
  align-items: stretch;
  border-bottom: 1px solid #2a313b;
`;

const HeaderButton = styled.button`
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex: 1;
  min-width: 0;
  padding: 8px 12px;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: #1c2129;
  }
  &:disabled {
    cursor: default;
  }
`;

const IconButton = styled.button`
  padding: 0 12px;
  border: none;
  border-left: 1px solid #2a313b;
  background: transparent;
  color: #9aa5b1;
  font-size: 15px;
  cursor: pointer;

  &:hover {
    background: #1c2129;
    color: #d7dde4;
  }
`;

const Name = styled.h2`
  margin: 0;
  font-size: 14px;
  font-weight: 600;
`;

const Meta = styled.span<{ warn?: boolean }>`
  margin-left: auto;
  font-size: 12px;
  color: ${(p) => (p.warn ? "#d29922" : "#6e7681")};
`;

interface Props {
  title: string;
  meta?: ReactNode;
  metaWarn?: boolean;
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
  children: ReactNode;
}

/** Panel used for each telemetry section: collapsible, optionally fullscreen. */
export function Card({ title, meta, metaWarn, fullscreen = false, onToggleFullscreen, children }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const toggle = useCallback(() => setCollapsed((c) => !c), []);
  const open = fullscreen || !collapsed;

  return (
    <Wrapper fullscreen={fullscreen}>
      <Header>
        <HeaderButton type="button" onClick={toggle} disabled={fullscreen} aria-expanded={open}>
          {!fullscreen && <span>{open ? "▾" : "▸"}</span>}
          <Name>{title}</Name>
          {meta && <Meta warn={metaWarn}>{meta}</Meta>}
        </HeaderButton>
        {onToggleFullscreen && (
          <IconButton
            type="button"
            onClick={onToggleFullscreen}
            title={fullscreen ? "Exit fullscreen (Esc)" : "Fullscreen"}
            aria-label={fullscreen ? "Exit fullscreen" : `Show ${title} fullscreen`}
          >
            {fullscreen ? "✕" : "⛶"}
          </IconButton>
        )}
      </Header>
      {open && children}
    </Wrapper>
  );
}
