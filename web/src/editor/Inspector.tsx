import styled from "@emotion/styled";
import { Tabs as AntTabs } from "antd";
import { useState } from "react";
import { groupOf, isGroupDisabled } from "../layout/groups";
import { INTERACTIVE_TYPES, statesFor, type Layout, type Page, type WidgetType } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { ActionPanel } from "./ActionPanel";
import { ContentPanel, type WidgetPatch } from "./ContentPanel";
import { PanelButton } from "./controls";
import { GroupPanel, MultiPanel } from "./GroupPanel";
import { LayoutPanel } from "./LayoutPanel";
import { LookPanel } from "./LookPanel";
import { changeType, deleteWidget, duplicateWidget, updateWidget } from "./ops";
import { StatesPanel } from "./StatesPanel";
import { StateStrip } from "./StateStrip";
import { selectedGroup, selectedIds, selectedWidget, useEditor } from "./store";

const Aside = styled.aside`
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  border-left: 1px solid var(--ant-color-border);
  background: var(--ant-color-bg-container);
`;

/** Under the fixed header (name, tabs, state preview): only this part scrolls. */
const Scroll = styled.div`
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
`;

const Header = styled.header`
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
  padding: 10px 12px;
  border-bottom: 1px solid var(--ant-color-split);

  & > strong {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 13px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  & > strong > small {
    color: var(--ant-color-text-tertiary);
    font-weight: normal;
  }
`;

const Tabs = styled(AntTabs)`
  flex: none;

  & .ant-tabs-nav {
    margin: 0;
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

  const onTab = (key: string) => setTab(key as Tab);
  const id = widget?.id;
  const onPatch = (patch: WidgetPatch, field: string) => id && apply((l) => updateWidget(l, id, patch), `${id}:${field}`);
  const onChangeType = (type: WidgetType) => id && apply((l) => changeType(l, id, type));
  const duplicate = () => {
    if (!id) return;
    const result = duplicateWidget(useEditor.getState().layout!, id);
    if (result) {
      apply(() => result.layout);
      select(result.id);
    }
  };
  const remove = () => {
    if (!id) return;
    apply((l) => deleteWidget(l, id));
    select(null);
  };
  const deselect = () => select(null);
  const owner = widget ? groupOf(widget, page.groups) : undefined;
  const groupDisabled = owner ? isGroupDisabled(owner, ctx) : false;

  if (group) {
    return (
      <Aside aria-label="Group settings">
        <Header>
          <strong>
            {group.title || group.id} <small>group</small>
          </strong>
          <PanelButton type="button" onClick={deselect} aria-label="Close (Esc)" title="Back to the layout settings (Esc)">
            ×
          </PanelButton>
        </Header>
        <Scroll>
          <GroupPanel layout={layout} page={page} group={group} ctx={ctx} />
        </Scroll>
      </Aside>
    );
  }

  if (ids.length > 1) {
    return (
      <Aside aria-label="Selection">
        <Scroll>
          <MultiPanel layout={layout} page={page} ids={ids} />
        </Scroll>
      </Aside>
    );
  }

  if (!widget) {
    return (
      <Aside aria-label="Layout settings">
        <Scroll>
          <LayoutPanel layout={layout} ctx={ctx} apply={apply} />
        </Scroll>
      </Aside>
    );
  }

  const interactive = INTERACTIVE_TYPES.includes(widget.type);
  const hasStates = statesFor(widget.type).length > 0;
  // Buttons and toggles take their colors from their states, so only display widgets have a Look tab.
  const hasLook = !interactive;
  const hidden = (tab === "action" && !interactive) || (tab === "states" && !hasStates) || (tab === "look" && !hasLook);
  const shown: Tab = hidden ? "content" : tab;

  return (
    <Aside aria-label="Widget settings">
      <Header>
        <strong>
          {widget.text?.split("\n")[0] || widget.id} <small>{widget.type}</small>
        </strong>
        <PanelButton type="button" onClick={duplicate} title="Duplicate (Ctrl+D)">
          Duplicate
        </PanelButton>
        <PanelButton type="button" onClick={remove} title="Delete (Del)">
          Delete
        </PanelButton>
        <PanelButton type="button" onClick={deselect} aria-label="Close (Esc)" title="Back to the layout settings (Esc)">
          ×
        </PanelButton>
      </Header>
      <Tabs
        centered
        activeKey={shown}
        onChange={onTab}
        items={[
          { key: "content", label: "Content" },
          ...(hasLook ? [{ key: "look", label: "Look" }] : []),
          ...(interactive ? [{ key: "action", label: "Action" }] : []),
          ...(hasStates ? [{ key: "states", label: "States" }] : []),
        ]}
      />
      {hasStates && <StateStrip layout={layout} widget={widget} ctx={ctx} groupDisabled={groupDisabled} />}
      <Scroll>
        {shown === "content" && <ContentPanel widget={widget} ctx={ctx} theme={layout.theme} onPatch={onPatch} onChangeType={onChangeType} />}
        {shown === "look" && <LookPanel widget={widget} theme={layout.theme} onPatch={onPatch} />}
        {shown === "action" && <ActionPanel widget={widget} onPatch={onPatch} />}
        {shown === "states" && <StatesPanel widget={widget} ctx={ctx} theme={layout.theme} groupDisabled={groupDisabled} onPatch={onPatch} />}
      </Scroll>
    </Aside>
  );
}
