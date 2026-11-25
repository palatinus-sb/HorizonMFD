import styled from "@emotion/styled";

/** Building blocks shared by the setup, devices and pairing pages. */

export const Bar = styled.header`
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 10px 16px;
  background: #161b22;
  border-bottom: 1px solid #2a313b;

  & > h1 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }
  & > nav {
    display: flex;
    gap: 16px;
    margin-left: auto;
  }
  & a {
    color: #58a6ff;
    text-decoration: none;
  }
  & a:hover {
    text-decoration: underline;
  }
`;

export const Main = styled.main`
  max-width: 820px;
  margin: 0 auto;
  padding: 20px 16px 40px;
`;

export const Intro = styled.p`
  margin: 0 0 16px;
  color: #9aa5b1;
  line-height: 1.5;
`;

export const Banner = styled.div<{ ok: boolean }>`
  display: flex;
  align-items: start;
  gap: 12px;
  margin: 0 0 16px;
  padding: 10px 14px;
  border: 1px solid ${(p) => (p.ok ? "#2f6f3e" : "#8e3a3a")};
  border-radius: 8px;
  background: ${(p) => (p.ok ? "#12261a" : "#2a1515")};
  line-height: 1.45;

  & > span {
    flex: 1;
  }
  & > button {
    border: none;
    background: transparent;
    color: #9aa5b1;
    font-size: 16px;
    cursor: pointer;
  }
`;

export const Notice = styled.p`
  margin: 0 0 16px;
  padding: 10px 14px;
  border: 1px solid #6b5419;
  border-radius: 8px;
  background: #2b2310;
  color: #e3b341;
  line-height: 1.45;
`;

export const Panel = styled.section`
  margin: 0 0 16px;
  padding: 14px 16px;
  border: 1px solid #2a313b;
  border-radius: 8px;
  background: #161b22;

  & > h2 {
    margin: 0 0 10px;
    font-size: 15px;
    font-weight: 600;
  }
`;

export const Muted = styled.p`
  margin: 0;
  color: #9aa5b1;
  line-height: 1.45;
`;
