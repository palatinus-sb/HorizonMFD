import styled from "@emotion/styled";
import { Typography } from "antd";

export const REPO_URL = "https://github.com/palatinus-sb/HorizonMFD";

const Line = styled(Typography.Paragraph)`
  && {
    margin: 16px 0 0;
    text-align: center;
    font-size: 13px;
    color: var(--ant-color-text-secondary);
  }
`;

/**
 * The app's Appropriate Legal Notices (GPL-3.0 section 5(d)): author, license, source and no warranty.
 * NOTICE (term 1b) requires every work based on HorizonMFD to keep showing the attribution in its UI, so keep this
 * visible on the home page.
 */
export function Attribution() {
  return (
    <Line>
      HorizonMFD by <a href={REPO_URL} target="_blank" rel="noreferrer">@ThePalatinus</a> · Free software under the{" "}
      <a href={`${REPO_URL}/blob/main/LICENSE`} target="_blank" rel="noreferrer">GNU GPL v3</a> with{" "}
      <a href={`${REPO_URL}/blob/main/NOTICE`} target="_blank" rel="noreferrer">additional terms</a>, with no
      warranty · <a href={REPO_URL} target="_blank" rel="noreferrer">Source code</a>
    </Line>
  );
}
