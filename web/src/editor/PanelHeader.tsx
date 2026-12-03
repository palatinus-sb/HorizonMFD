import styled from "@emotion/styled";
import { AppstoreOutlined, BlockOutlined, BorderOuterOutlined, SelectOutlined } from "@ant-design/icons";
import { Tabs as AntTabs } from "antd";
import type { ReactNode } from "react";
import type { PanelMode } from "./modes";

// The side panel's header, the same in every mode: an icon and a tag in the mode's color
// (`--mode-color`, set on the panel), over a tint of it, so the layout, a widget, a group and a
// multi-selection each look their own.

const ICONS: Record<PanelMode, ReactNode> = {
  layout: <AppstoreOutlined />,
  widget: <BlockOutlined />,
  group: <BorderOuterOutlined />,
  selection: <SelectOutlined />,
};

const Bar = styled.header`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  flex: none;
  padding: 9px 12px 10px;
  border-top: 3px solid var(--mode-color);
  border-bottom: 1px solid var(--ant-color-split);
  background: color-mix(in srgb, var(--mode-color) 10%, var(--ant-color-bg-container));
`;

const Chip = styled.span`
  display: grid;
  flex: none;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--mode-color) 22%, transparent);
  color: var(--mode-color);
  font-size: 14px;
`;

const Titles = styled.div`
  display: flex;
  /* A narrow panel: the buttons wrap to a line of their own rather than squeeze the title. */
  flex: 1 1 120px;
  flex-direction: column;
  min-width: 0;

  & > strong {
    overflow: hidden;
    font-size: 13px;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

const Tag = styled.span`
  align-self: flex-start;
  max-width: 100%;
  overflow: hidden;
  padding: 0 6px;
  text-overflow: ellipsis;
  white-space: nowrap;
  border: 1px solid color-mix(in srgb, var(--mode-color) 60%, transparent);
  border-radius: 999px;
  color: var(--mode-color);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.06em;
  line-height: 16px;
  text-transform: uppercase;
`;

const Actions = styled.div`
  display: flex;
  flex: none;
  gap: 6px;
  margin-left: auto;
`;

interface Props {
  mode: PanelMode;
  title: ReactNode;
  /** What it is: the widget's kind, "Layout", "Group"… */
  tag: string;
  /** Buttons at the end (Duplicate, Delete, ×…). */
  children?: ReactNode;
}

export function PanelHeader({ mode, title, tag, children }: Props) {
  return (
    <Bar>
      <Chip aria-hidden>{ICONS[mode]}</Chip>
      <Titles>
        <strong>{title}</strong>
        <Tag>{tag}</Tag>
      </Titles>
      {children && <Actions>{children}</Actions>}
    </Bar>
  );
}

/** The panel's tabs, in the mode's color. */
export const PanelTabs = styled(AntTabs)`
  flex: none;

  & .ant-tabs-nav {
    margin: 0;
  }
  & .ant-tabs-ink-bar {
    background: var(--mode-color);
  }
  && .ant-tabs-tab:hover,
  && .ant-tabs-tab.ant-tabs-tab-active .ant-tabs-tab-btn {
    color: var(--mode-color);
  }
`;
