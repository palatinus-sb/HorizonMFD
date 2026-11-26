import styled from "@emotion/styled";
import { Link } from "react-router";
import { Bar, Intro, Main, Muted, Notice, Panel } from "../components/Page";
import { useHub } from "../hub/HubProvider";
import { useScreenReport } from "../hub/useScreenReport";
import { useDocumentTitle } from "../useDocumentTitle";
import { useLayouts } from "./useLayouts";

const List = styled.ul`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;

  & > li {
    display: flex;
    gap: 6px;
  }
  & a {
    display: flex;
    align-items: baseline;
    gap: 12px;
    padding: 14px 16px;
    border: 1px solid #2a313b;
    border-radius: 8px;
    background: #0f1216;
    color: #e6edf3;
    font-size: 17px;
    text-decoration: none;
  }
  & a:first-of-type {
    flex: 1;
  }
  & a:hover {
    border-color: #58a6ff;
  }
  & span {
    margin-left: auto;
    color: #9aa5b1;
    font-size: 13px;
  }
  /* "Edit": smaller, beside the layout. */
  & a + a {
    align-items: center;
    color: #9aa5b1;
    font-size: 13px;
  }
`;

/** The layouts on the PC, to pick one to view. */
export function LayoutsPage() {
  useDocumentTitle("SC Data Tunnel – Layouts");
  useScreenReport();
  const { state } = useHub();
  const { layouts, error } = useLayouts();

  return (
    <>
      <Bar>
        <h1>Layouts</h1>
        <nav>
          <Link to="/edit">Edit layouts</Link>
        </nav>
      </Bar>
      <Main>
        <Intro>
          Pick a layout to use on this device. Layouts are stored on the PC, in <code>%APPDATA%\sc-data-tunnel\layouts</code>
          ; changes to them show up here straight away.
        </Intro>
        {state === "unpaired" && (
          <Notice>
            This device is not paired with the PC. <a href="/pair">Pair it</a>
          </Notice>
        )}
        {error && <Notice>Can't load the layouts ({error}).</Notice>}
        <Panel>
          {layouts === null ? (
            <Muted>Loading…</Muted>
          ) : layouts.length === 0 ? (
            <Muted>
              No layouts yet. Create one in the <Link to="/edit">editor</Link>, or for a device on the PC's devices page.
            </Muted>
          ) : (
            <List>
              {layouts.map((l) => (
                <li key={l.id}>
                  <Link to={`/view/${encodeURIComponent(l.id)}`}>
                    {l.name}
                    <span>
                      {l.pages} page{l.pages === 1 ? "" : "s"}
                    </span>
                  </Link>
                  <Link to={`/edit/${encodeURIComponent(l.id)}`} aria-label={`Edit ${l.name}`}>
                    Edit
                  </Link>
                </li>
              ))}
            </List>
          )}
        </Panel>
      </Main>
    </>
  );
}
