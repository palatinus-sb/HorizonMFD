import styled from "@emotion/styled";
import { List } from "antd";
import { Link } from "react-router";

// A list row that is a link as a whole: it lights up on hover, and a click anywhere on it follows the link. The
// row's link (RowLink) stretches over the row, so it stays a real link (middle-click, "open in new tab"); the
// row's buttons sit above it and keep their own clicks.

export const LinkRow = styled(List.Item)`
  && {
    position: relative;
    padding: 12px 16px;
    border-radius: var(--ant-border-radius);
    transition: background-color 0.2s;
  }
  &&:hover,
  &&:focus-within {
    background: var(--ant-color-fill-tertiary);
  }
  &&:hover a.row-link {
    color: var(--ant-color-primary);
  }

  /* The buttons, above the stretched link. */
  & .ant-list-item-action {
    position: relative;
    z-index: 1;
  }
`;

export const RowLink = styled(Link)`
  flex: 1;
  min-width: 0;
  color: var(--ant-color-text);
  font-size: 16px;
  overflow-wrap: anywhere;

  &::after {
    content: "";
    position: absolute;
    inset: 0;
  }
  &:focus-visible {
    outline: none;
  }
`;
