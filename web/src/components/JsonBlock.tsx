import styled from "@emotion/styled";

export const JsonBlock = styled.div<{ fullscreen?: boolean }>`
  margin: 0;
  padding: 10px 12px;
  overflow: auto;
  max-height: ${(p) => (p.fullscreen ? "none" : "480px")};
  flex: ${(p) => (p.fullscreen ? "1" : "initial")};
  font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
  font-size: ${(p) => (p.fullscreen ? "14px" : "12px")};
  line-height: 1.45;
  color: var(--ant-color-text);
  background: var(--ant-color-bg-layout);
  white-space: pre;
`;

export const Muted = styled.div`
  padding: 10px 12px;
  color: var(--ant-color-text-tertiary);
  font-style: italic;
`;
