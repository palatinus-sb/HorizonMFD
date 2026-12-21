import styled from "@emotion/styled";
import { DeleteOutlined, EditOutlined, LeftOutlined, PlusOutlined, RightOutlined, ThunderboltOutlined } from "@ant-design/icons";
import { App, Button, Input, Tooltip, type InputRef } from "antd";
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type MouseEvent } from "react";
import type { Layout } from "../layout/types";
import { describeCondition } from "./conditions";
import { addPage, deletePage, movePage, renamePage } from "./ops";
import { useEditor } from "./store";

const Tabs = styled.nav`
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  overflow-x: auto;
`;

interface Props {
  layout: Layout;
  pageId: string;
}

/** The pages: pick one, add one, and rename (double-click), move or delete the current one. */
export function PageTabs({ layout, pageId }: Props) {
  const { modal } = App.useApp();
  const apply = useEditor((s) => s.apply);
  const setPage = useEditor((s) => s.setPage);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const input = useRef<InputRef>(null);
  const index = layout.pages.findIndex((p) => p.id === pageId);
  const page = layout.pages[index];

  useEffect(() => {
    if (renaming) input.current?.select();
  }, [renaming]);

  const pick = (e: MouseEvent<HTMLElement>) => setPage(e.currentTarget.dataset.page!);
  const startRename = (e: MouseEvent<HTMLElement>) => {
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
    const target = page.id;
    if (count === 0) {
      apply((l) => deletePage(l, target));
      return;
    }
    modal.confirm({
      title: `Delete the page “${page.name}”?`,
      content: `Its ${count} widget${count === 1 ? "" : "s"} go with it. Undo brings it back.`,
      okText: "Delete page",
      okButtonProps: { danger: true },
      onOk: () => apply((l) => deletePage(l, target)),
    });
  };

  return (
    <Tabs aria-label="Pages">
      {layout.pages.map((p) =>
        renaming === p.id ? (
          <Input
            key={p.id}
            ref={input}
            value={draft}
            onChange={onDraft}
            onBlur={commit}
            onKeyDown={onKey}
            aria-label="Page name"
            maxLength={40}
            style={{ width: 140 }}
          />
        ) : (
          <Button
            key={p.id}
            type={p.id === pageId ? "primary" : "default"}
            ghost={p.id === pageId}
            data-page={p.id}
            aria-current={p.id === pageId ? "page" : undefined}
            onClick={pick}
            onDoubleClick={startRename}
            icon={p.showWhen ? <ThunderboltOutlined aria-label="Switches here by itself" /> : undefined}
            title={p.showWhen ? `The viewer switches here when ${describeCondition(p.showWhen)}. Double-click to rename` : "Double-click to rename"}
          >
            {p.name}
          </Button>
        ),
      )}
      <Tooltip title="Add a page">
        <Button type="dashed" icon={<PlusOutlined />} onClick={add}>
          Page
        </Button>
      </Tooltip>
      {page && (
        <>
          <Tooltip title="Rename this page">
            <Button type="text" icon={<EditOutlined />} onClick={renameCurrent} aria-label="Rename this page" />
          </Tooltip>
          <Button type="text" icon={<LeftOutlined />} onClick={left} disabled={index <= 0} aria-label="Move this page left" />
          <Button
            type="text"
            icon={<RightOutlined />}
            onClick={right}
            disabled={index >= layout.pages.length - 1}
            aria-label="Move this page right"
          />
          <Tooltip title="Delete this page">
            <Button type="text" danger icon={<DeleteOutlined />} onClick={remove} disabled={layout.pages.length <= 1} aria-label="Delete this page" />
          </Tooltip>
        </>
      )}
    </Tabs>
  );
}
