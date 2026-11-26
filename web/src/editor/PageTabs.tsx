import styled from "@emotion/styled";
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type MouseEvent } from "react";
import type { Layout } from "../layout/types";
import { inputStyles, SmallButton } from "./controls";
import { addPage, deletePage, movePage, renamePage } from "./ops";
import { useEditor } from "./store";

const Tabs = styled.nav`
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  overflow-x: auto;
`;

const Tab = styled.button`
  padding: 4px 10px;
  border: 1px solid #2a313b;
  border-radius: 6px;
  background: #161b22;
  color: inherit;
  font: inherit;
  font-size: 13px;
  white-space: nowrap;
  cursor: pointer;

  &[aria-current="page"] {
    border-color: #58a6ff;
    color: #58a6ff;
  }
`;

const NameInput = styled.input`
  ${inputStyles}
  width: 140px;
`;

interface Props {
  layout: Layout;
  pageId: string;
}

/** The pages: pick one, add one, and rename (double-click), move or delete the current one. */
export function PageTabs({ layout, pageId }: Props) {
  const apply = useEditor((s) => s.apply);
  const setPage = useEditor((s) => s.setPage);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const index = layout.pages.findIndex((p) => p.id === pageId);
  const page = layout.pages[index];

  useEffect(() => {
    if (renaming) input.current?.select();
  }, [renaming]);

  const pick = (e: MouseEvent<HTMLButtonElement>) => setPage(e.currentTarget.dataset.page!);
  const startRename = (e: MouseEvent<HTMLButtonElement>) => {
    const id = e.currentTarget.dataset.page!;
    setDraft(layout.pages.find((p) => p.id === id)?.name ?? "");
    setRenaming(id);
  };
  const renameCurrent = () => {
    if (!page) return;
    setDraft(page.name);
    setRenaming(page.id);
  };
  const onDraft = (e: ChangeEvent<HTMLInputElement>) => setDraft(e.target.value);
  const commit = () => {
    if (renaming) apply((l) => renamePage(l, renaming, draft));
    setRenaming(null);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") commit();
    if (e.key === "Escape") setRenaming(null);
  };

  const add = () => {
    const result = addPage(useEditor.getState().layout!);
    apply(() => result.layout);
    setPage(result.pageId);
  };
  const left = () => page && apply((l) => movePage(l, page.id, -1));
  const right = () => page && apply((l) => movePage(l, page.id, 1));
  const remove = () => {
    if (!page) return;
    const count = page.widgets.length;
    if (count > 0 && !window.confirm(`Delete the page “${page.name}” and its ${count} widget${count === 1 ? "" : "s"}? (Undo brings it back.)`)) return;
    apply((l) => deletePage(l, page.id));
  };

  return (
    <Tabs aria-label="Pages">
      {layout.pages.map((p) =>
        renaming === p.id ? (
          <NameInput key={p.id} ref={input} value={draft} onChange={onDraft} onBlur={commit} onKeyDown={onKey} aria-label="Page name" maxLength={40} />
        ) : (
          <Tab key={p.id} type="button" data-page={p.id} aria-current={p.id === pageId ? "page" : undefined} onClick={pick} onDoubleClick={startRename} title="Double-click to rename">
            {p.name}
          </Tab>
        ),
      )}
      <SmallButton type="button" onClick={add} title="Add a page">
        + Page
      </SmallButton>
      {page && (
        <>
          <SmallButton type="button" onClick={renameCurrent} title="Rename this page">
            Rename
          </SmallButton>
          <SmallButton type="button" onClick={left} disabled={index <= 0} aria-label="Move this page left">
            ←
          </SmallButton>
          <SmallButton type="button" onClick={right} disabled={index >= layout.pages.length - 1} aria-label="Move this page right">
            →
          </SmallButton>
          <SmallButton type="button" onClick={remove} disabled={layout.pages.length <= 1} title="Delete this page">
            Delete page
          </SmallButton>
        </>
      )}
    </Tabs>
  );
}
