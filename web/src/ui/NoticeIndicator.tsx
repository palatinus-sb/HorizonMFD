import styled from "@emotion/styled";
import { CheckCircleFilled, CloseCircleFilled, ExclamationCircleFilled, InfoCircleFilled } from "@ant-design/icons";
import { Alert, Badge, Button, Flex, Popover } from "antd";
import type { ReactNode } from "react";
import { useNoticeStore, type NoticeTone } from "./notices";

const ORDER: NoticeTone[] = ["error", "warning", "info", "success"];

const ICONS: Record<NoticeTone, ReactNode> = {
  error: <CloseCircleFilled style={{ color: "var(--ant-color-error)" }} />,
  warning: <ExclamationCircleFilled style={{ color: "var(--ant-color-warning)" }} />,
  info: <InfoCircleFilled style={{ color: "var(--ant-color-info)" }} />,
  success: <CheckCircleFilled style={{ color: "var(--ant-color-success)" }} />,
};

const LABELS: Record<NoticeTone, string> = { error: "Problems", warning: "Warnings", info: "Notes", success: "Messages" };

/** Always takes its place, shown or not, so the header doesn't shift when the first message comes. */
const Slot = styled.span<{ empty: boolean }>`
  flex: none;
  visibility: ${(p) => (p.empty ? "hidden" : "visible")};
`;

const List = styled(Flex)`
  width: min(360px, 80vw);
  max-height: 60vh;
  overflow-y: auto;
`;

/**
 * The messages now in force (ui/notices.tsx), behind one icon: colored by the worst of them, with their count.
 * Click it for the whole messages and their buttons.
 */
export function NoticeIndicator() {
  const notices = Object.entries(useNoticeStore((s) => s.notices));
  const worst = ORDER.find((tone) => notices.some(([, n]) => n.tone === tone)) ?? "info";

  const content = (
    <List vertical gap={8}>
      {notices.map(([key, n]) => (
        <Alert key={key} type={n.tone} showIcon title={n.title} description={n.description} action={n.actions} />
      ))}
    </List>
  );

  return (
    <Slot empty={notices.length === 0} aria-hidden={notices.length === 0}>
      <Popover
        content={content}
        trigger="click"
        placement="bottomRight"
        // Inside the page: the viewer's popup then turns with a rotated screen.
        getPopupContainer={(trigger) => trigger.parentElement ?? document.body}
      >
        <Badge count={notices.length} size="small" offset={[-4, 4]} color={`var(--ant-color-${worst})`}>
          <Button type="text" icon={ICONS[worst]} aria-label={`${LABELS[worst]}: ${notices.length}`} />
        </Badge>
      </Popover>
    </Slot>
  );
}
