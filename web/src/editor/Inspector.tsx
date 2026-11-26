import styled from "@emotion/styled";
import { useCallback, useState, type MouseEvent } from "react";
import { groupOf, isGroupDisabled } from "../layout/groups";
import { INTERACTIVE_TYPES, type Layout, type Page, type WidgetType } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { ActionPanel } from "./ActionPanel";
import { ContentPanel, type WidgetPatch } from "./ContentPanel";
import { SmallButton } from "./controls";
import { GroupPanel, MultiPanel } from "./GroupPanel";
import { LayoutPanel } from "./LayoutPanel";
import { LookPanel } from "./LookPanel";
import { changeType, deleteWidget, duplicateWidget, updateWidget } from "./ops";
import { StatesPanel } from "./StatesPanel";
import { selectedGroup, selectedIds, selectedWidget, useEditor } from "./store";

const Aside = styled.aside`
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
  border-left: 1px solid #1c2128;
  background: #0f1216;
`;

const Header = styled.header`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 12px;
  border-bottom: 1px solid #1c2128;

  & > strong {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 13px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  & > strong > small {
    color: #7d8590;
    font-weight: normal;
  }
`;

const Tabs = styled.nav`
  display: flex;
  border-bottom: 1px solid #1c2128;

  & > button {
    flex: 1;
    padding: 7px 4px;
    border: none;
    border-bottom: 2px solid transparent;
    background: transparent;
    color: #9aa5b1;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  & > button[aria-selected="true"] {
    border-bottom-color: #58a6ff;
    color: #e6edf3;
  }
`;

type Tab = "content" | "look" | "action" | "states";

interface Props {
  layout: Layout;
  page: Page;
  ctx: ValueContext;
}

/**
 * The side panel: the selected widget's settings in tabs, a selected group's, a multi-selection's,
 * or the layout's when nothing is selected.
 */
export function Inspector({ layout, page, ctx }: Props) {
  const widget = useEditor(selectedWidget);
  const group = useEditor(selectedGroup);
  const ids = useEditor(selectedIds);
  const apply = useEditor((s) => s.apply);
  const select = useEditor((s) => s.select);
  const [tab, setTab] = useState<Tab>("content");

  const onTab = useCallback((e: MouseEvent<HTMLButtonElement>) => setTab(e.currentTarget.dataset.tab as Tab), []);
  const id = widget?.id;
  const onPatch = useCallback((patch: WidgetPatch, field: string) => id && apply((l) => updateWidget(l, id, patch), `${id}:${field}`), [apply, id]);
  const onChangeType = useCallback((type: WidgetType) => id && apply((l) => changeType(l, id, type)), [apply, id]);
  const duplicate = useCallback(() => {
    if (!id) return;
    const result = duplicateWidget(useEditor.getState().layout!, id);
    if (result) {
      apply(() => result.layout);
      select(result.id);
    }
  }, [apply, select, id]);
  const remove = useCallback(() => {
    if (!id) return;
    apply((l) => deleteWidget(l, id));
    select(null);
  }, [apply, select, id]);
  const deselect = useCallback(() => select(null), [select]);
  const owner = widget ? groupOf(widget, page.groups) : undefined;
  const groupDisabled = owner ? isGroupDisabled(owner, ctx) : false;

  if (group) {
    return (
      <Aside aria-label="Group settings">
        <Header>
          <strong>
            {group.title || group.id} <small>group</small>
          </strong>
          <SmallButton type="button" onClick={deselect} aria-label="Close (Esc)" title="Back to the layout settings (Esc)">
            ×
          </SmallButton>
        </Header>
        <GroupPanel layout={layout} page={page} group={group} ctx={ctx} />
      </Aside>
    );
  }

  if (ids.length > 1) {
    return (
      <Aside aria-label="Selection">
        <MultiPanel layout={layout} page={page} ids={ids} />
      </Aside>
    );
  }

  if (!widget) {
    return (
      <Aside aria-label="Layout settings">
        <LayoutPanel layout={layout} apply={apply} />
      </Aside>
    );
  }

  const interactive = INTERACTIVE_TYPES.includes(widget.type);
  const shown: Tab = tab === "action" && !interactive ? "content" : tab;

  return (
    <Aside aria-label="Widget settings">
      <Header>
        <strong>
          {widget.text?.split("\n")[0] || widget.id} <small>{widget.type}</small>
        </strong>
        <SmallButton type="button" onClick={duplicate} title="Duplicate (Ctrl+D)">
          Duplicate
        </SmallButton>
        <SmallButton type="button" onClick={remove} title="Delete (Del)">
          Delete
        </SmallButton>
        <SmallButton type="button" onClick={deselect} aria-label="Close (Esc)" title="Back to the layout settings (Esc)">
          ×
        </SmallButton>
      </Header>
      <Tabs role="tablist">
        <button type="button" role="tab" data-tab="content" aria-selected={shown === "content"} onClick={onTab}>
          Content
        </button>
        <button type="button" role="tab" data-tab="look" aria-selected={shown === "look"} onClick={onTab}>
          Look
        </button>
        {interactive && (
          <button type="button" role="tab" data-tab="action" aria-selected={shown === "action"} onClick={onTab}>
            Action
          </button>
        )}
        <button type="button" role="tab" data-tab="states" aria-selected={shown === "states"} onClick={onTab}>
          States
        </button>
      </Tabs>
      {shown === "content" && <ContentPanel widget={widget} ctx={ctx} theme={layout.theme} onPatch={onPatch} onChangeType={onChangeType} />}
      {shown === "look" && <LookPanel widget={widget} theme={layout.theme} onPatch={onPatch} />}
      {shown === "action" && <ActionPanel widget={widget} onPatch={onPatch} />}
      {shown === "states" && <StatesPanel widget={widget} ctx={ctx} theme={layout.theme} groupDisabled={groupDisabled} onPatch={onPatch} />}
    </Aside>
  );
}
