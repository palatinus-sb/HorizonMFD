import styled from "@emotion/styled";
import {
  AppstoreOutlined,
  BugOutlined,
  EditOutlined,
  HomeOutlined,
  MobileOutlined,
  SettingOutlined,
  ToolOutlined,
} from "@ant-design/icons";
import { Flex, Layout, Menu, Typography, type MenuProps } from "antd";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { NoticeIndicator } from "./NoticeIndicator";
import { useClientKind } from "./useClientKind";

/** The app's pages, in menu order. `pcOnly`: hidden on phones and tablets (the server refuses them there). */
export const NAV_PAGES = [
  { path: "/", label: "Home", icon: <HomeOutlined />, pcOnly: false },
  { path: "/view", label: "Layouts", icon: <AppstoreOutlined />, pcOnly: false },
  { path: "/edit", label: "Editor", icon: <EditOutlined />, pcOnly: true },
  { path: "/devices", label: "Devices", icon: <MobileOutlined />, pcOnly: true },
  { path: "/setup", label: "Game setup", icon: <ToolOutlined />, pcOnly: true },
  { path: "/debug/", label: "Debug", icon: <BugOutlined />, pcOnly: true },
  { path: "/settings", label: "Settings", icon: <SettingOutlined />, pcOnly: true },
] as const;

/** The whole window: the header (and a subheader) stay, and only the page below them scrolls. */
const Shell = styled(Layout)`
  height: 100dvh;
  overflow: hidden;
`;

const Header = styled(Layout.Header)`
  flex: none;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 16px;
  border-bottom: 1px solid var(--ant-color-border);
`;

const Brand = styled(Link)`
  flex: none;
  color: var(--ant-color-text);
  font-size: 16px;
  font-weight: 600;
  white-space: nowrap;

  &:hover {
    color: var(--ant-color-primary);
  }
`;

const Nav = styled(Menu)`
  flex: 1;
  min-width: 0;
  justify-content: flex-end;
  border-bottom: none;
`;

/**
 * The page's scroll area. Its scrollbar is inside it, under the header, and its gutter is always reserved, so
 * the page doesn't shift sideways when it becomes long enough to scroll.
 */
const Scroll = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-gutter: stable;
`;

const Content = styled(Layout.Content, { shouldForwardProp: (p) => p !== "wide" })<{ wide: boolean }>`
  width: 100%;
  max-width: ${(p) => (p.wide ? "none" : "880px")};
  margin: 0 auto;
  padding: 20px 16px 40px;
`;

const Title = styled(Typography.Title)`
  && {
    margin: 0;
  }
`;

/** The menu key for a path: the page it belongs to. */
function selectedKey(pathname: string): string {
  if (pathname === "/") return "/";
  return NAV_PAGES.find((p) => p.path !== "/" && pathname.startsWith(p.path.replace(/\/$/, "")))?.path ?? "";
}

interface Props {
  /** The page's heading, shown above its content. */
  title?: ReactNode;
  /** Actions shown beside the heading. */
  extra?: ReactNode;
  /** Full width instead of a reading column (the debug page's grid of cards). */
  wide?: boolean;
  /** Shown between the header and the page (the debug page's status bar). */
  subheader?: ReactNode;
  children: ReactNode;
}

/** Every page except the viewer, the editor and pairing: the header with the app's menu, then the page. */
export function AppShell({ title, extra, wide = false, subheader, children }: Props) {
  const { pathname } = useLocation();
  const client = useClientKind();
  const items: MenuProps["items"] = NAV_PAGES.filter((p) => !p.pcOnly || client === "local").map((p) => ({
    key: p.path,
    icon: p.icon,
    label: <Link to={p.path}>{p.label}</Link>,
  }));

  return (
    <Shell>
      <Header>
        <Brand to="/">HorizonMFD</Brand>
        <Nav mode="horizontal" items={items} selectedKeys={[selectedKey(pathname)]} />
        <NoticeIndicator />
      </Header>
      {subheader}
      <Scroll>
        <Content wide={wide}>
          {(title || extra) && (
            <Flex align="center" justify="space-between" gap={12} wrap style={{ marginBottom: 16 }}>
              {title && <Title level={3}>{title}</Title>}
              {extra && (
                <Flex gap={8} wrap align="center">
                  {extra}
                </Flex>
              )}
            </Flex>
          )}
          {children}
        </Content>
      </Scroll>
    </Shell>
  );
}

/** A page's opening explanation. */
export const Intro = styled(Typography.Paragraph)`
  && {
    color: var(--ant-color-text-secondary);
    line-height: 1.5;
  }
`;
