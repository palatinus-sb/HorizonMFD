import styled from "@emotion/styled";
import { useCallback } from "react";
import type { CheckStatus, SetupCheck, SetupFix } from "./types";

const TONES: Record<CheckStatus, { color: string; icon: string; label: string }> = {
  ok: { color: "#3fb950", icon: "✓", label: "Done" },
  failed: { color: "#f85149", icon: "✕", label: "Needs attention" },
  waiting: { color: "#d29922", icon: "…", label: "Waiting" },
  skipped: { color: "#6e7681", icon: "–", label: "Not checked yet" },
};

const Row = styled.li<{ highlight: boolean; muted: boolean }>`
  display: grid;
  grid-template-columns: 32px 1fr auto;
  gap: 4px 14px;
  align-items: start;
  padding: 14px 16px;
  border: 1px solid ${(p) => (p.highlight ? "#3a434f" : "#2a313b")};
  border-radius: 8px;
  background: ${(p) => (p.highlight ? "#1c2129" : "#161b22")};
  opacity: ${(p) => (p.muted ? 0.6 : 1)};
`;

const Badge = styled.span<{ tone: string }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 1px solid ${(p) => p.tone};
  color: ${(p) => p.tone};
  font-size: 14px;
  font-weight: 700;
  line-height: 1;
`;

const Body = styled.div`
  min-width: 0;
`;

const Title = styled.h2`
  margin: 3px 0 4px;
  font-size: 15px;
  font-weight: 600;
`;

const StepNumber = styled.span`
  margin-right: 8px;
  color: #6e7681;
  font-variant-numeric: tabular-nums;
`;

const Detail = styled.p`
  margin: 0;
  color: #9aa5b1;
  line-height: 1.45;
  overflow-wrap: anywhere;
`;

const Manual = styled.details`
  margin-top: 8px;
  color: #9aa5b1;

  & > summary {
    cursor: pointer;
    color: #58a6ff;
    width: fit-content;
  }
  & ol {
    margin: 6px 0 0;
    padding-left: 20px;
    line-height: 1.5;
  }
  & li {
    overflow-wrap: anywhere;
  }
`;

export const ActionButton = styled.button<{ danger?: boolean }>`
  padding: 6px 14px;
  border-radius: 6px;
  border: 1px solid ${(p) => (p.danger ? "#8e3a3a" : "#2f6f3e")};
  background: ${(p) => (p.danger ? "#3a1d1d" : "#1d3a26")};
  color: #e6edf3;
  font: inherit;
  white-space: nowrap;
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: ${(p) => (p.danger ? "#f85149" : "#3fb950")};
  }
  &:disabled {
    opacity: 0.6;
    cursor: progress;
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
  const handleFix = useCallback(() => {
    if (fix) onFix(fix);
  }, [fix, onFix]);
  return (
    <Row highlight={highlight} muted={check.status === "skipped"}>
      <Badge tone={tone.color} title={tone.label} aria-label={tone.label}>
        {tone.icon}
      </Badge>
      <Body>
        <Title>
          {index !== undefined && <StepNumber>{index + 1}.</StepNumber>}
          {check.title}
        </Title>
        <Detail>{check.detail}</Detail>
        {check.status !== "ok" && check.manual.length > 0 && (
          <Manual>
            <summary>Do it by hand</summary>
            <ol>
              {check.manual.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </Manual>
        )}
      </Body>
      {(check.status === "failed" || check.status === "waiting") && fix && (
        <ActionButton type="button" disabled={busy} onClick={handleFix}>
          {fix.label}
        </ActionButton>
      )}
    </Row>
  );
}
