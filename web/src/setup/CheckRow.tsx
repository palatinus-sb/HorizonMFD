import styled from "@emotion/styled";
import { CheckCircleFilled, CloseCircleFilled, LoadingOutlined, MinusCircleOutlined } from "@ant-design/icons";
import { Button, Card, Collapse, Flex, Tooltip, Typography } from "antd";
import type { ReactNode } from "react";
import type { CheckStatus, SetupCheck, SetupFix } from "./types";

const TONES: Record<CheckStatus, { color: string; icon: ReactNode; label: string }> = {
  ok: { color: "var(--ant-color-success)", icon: <CheckCircleFilled />, label: "Done" },
  failed: { color: "var(--ant-color-error)", icon: <CloseCircleFilled />, label: "Needs attention" },
  waiting: { color: "var(--ant-color-warning)", icon: <LoadingOutlined />, label: "Waiting" },
  skipped: { color: "var(--ant-color-text-quaternary)", icon: <MinusCircleOutlined />, label: "Not checked yet" },
};

const Row = styled(Card, { shouldForwardProp: (p) => p !== "highlight" && p !== "muted" })<{ highlight: boolean; muted: boolean }>`
  opacity: ${(p) => (p.muted ? 0.6 : 1)};
  ${(p) => (p.highlight ? "border-color: var(--ant-color-primary-border);" : "")}
`;

const Icon = styled.span<{ tone: string }>`
  flex: none;
  color: ${(p) => p.tone};
  font-size: 22px;
  line-height: 1;
`;

const Body = styled.div`
  flex: 1;
  min-width: 0;
`;

const Title = styled(Typography.Title)`
  && {
    margin: 0 0 4px;
  }
`;

const Manual = styled(Collapse)`
  margin-top: 8px;

  & ol {
    margin: 0;
    padding-left: 20px;
    line-height: 1.5;
  }
  & li {
    overflow-wrap: anywhere;
  }
`;

interface Props {
  check: SetupCheck;
  /** The step number, shown as index + 1. Omitted for a check shown on its own. */
  index?: number;
  highlight: boolean;
  busy: boolean;
  onFix: (fix: SetupFix) => void;
}

export function CheckRow({ check, index, highlight, busy, onFix }: Props) {
  const tone = TONES[check.status];
  const { fix } = check;
  const handleFix = () => {
    if (fix) onFix(fix);
  };
  return (
    <Row size="small" highlight={highlight} muted={check.status === "skipped"}>
      <Flex gap={14} align="start">
        <Tooltip title={tone.label}>
          <Icon tone={tone.color} aria-label={tone.label} role="img">
            {tone.icon}
          </Icon>
        </Tooltip>
        <Body>
          <Title level={5}>
            {index !== undefined && <Typography.Text type="secondary">{index + 1}. </Typography.Text>}
            {check.title}
          </Title>
          <Typography.Text type="secondary" style={{ overflowWrap: "anywhere" }}>
            {check.detail}
          </Typography.Text>
          {check.status !== "ok" && check.manual.length > 0 && (
            <Manual
              ghost
              items={[
                {
                  key: "manual",
                  label: "Do it by hand",
                  children: (
                    <ol>
                      {check.manual.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                  ),
                },
              ]}
            />
          )}
        </Body>
        {(check.status === "failed" || check.status === "waiting") && fix && (
          <Button type="primary" disabled={busy} onClick={handleFix}>
            {fix.label}
          </Button>
        )}
      </Flex>
    </Row>
  );
}
