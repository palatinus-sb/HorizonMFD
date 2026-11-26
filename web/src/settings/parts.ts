import styled from "@emotion/styled";

// Pieces shared by the settings page's sections.

export const Fields = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 560px;
`;

export const FieldError = styled.p`
  margin: 0;
  color: #ff9492;
  font-size: 12px;
`;

const buttonStyles = `
  display: inline-block;
  padding: 6px 16px;
  border: 1px solid #3a434f;
  border-radius: 6px;
  background: #21262d;
  color: #e6edf3;
  font: inherit;
  text-decoration: none;
  cursor: pointer;

  &[data-primary="true"] {
    border-color: #2f6f3e;
    background: #1d3a26;
  }
  &[data-danger="true"] {
    border-color: #8e3a3a;
  }
  &:hover:not(:disabled) {
    border-color: #6e7681;
  }
  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
`;

export const Button = styled.button`
  ${buttonStyles}
`;

/** A link that looks like a button (downloads). */
export const ButtonLink = styled.a`
  ${buttonStyles}
`;

export const ButtonRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
`;

/** A small table of rows (cached builds, backups). */
export const List = styled.table`
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;

  & th {
    text-align: left;
    font-weight: 500;
    color: #9aa5b1;
  }
  & th,
  & td {
    padding: 4px 8px 4px 0;
    border-bottom: 1px solid #21262d;
    vertical-align: middle;
  }
`;
