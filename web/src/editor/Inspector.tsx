import styled from "@emotion/styled";
import { Tabs as AntTabs } from "antd";
import { useState } from "react";
import { groupOf, isGroupDisabled } from "../layout/groups";
import { effectiveTheme } from "../layout/presets";
import type { InputAction, Layout, Page } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { isControl, kindOf, widgetName } from "../widgets/registry";
import { ActionPanel } from "./ActionPanel";
import { FONT_SIZE, layoutFamilyName } from "../layout/fonts";
import { Hint, PanelButton, PanelSection } from "./controls";
import { FontFields } from "./FontFields";
import { GroupPanel, MultiPanel } from "./GroupPanel";
import { LayoutPanel } from "./LayoutPanel";
import { deleteWidget, duplicateWidget, updateWidget } from "./ops";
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

type Tab = "options" | "action";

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
  const [tab, setTab] = useState<Tab>("options");

  const onTab = (key: string) => setTab(key as Tab);
  const id = widget?.id;
  const onPatch = (patch: object, field: string) => id && apply((l) => updateWidget(l, id, patch), `${id}:${field}`);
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

  const kind = kindOf(widget);
  const control = isControl(widget);
  const shown: Tab = tab === "action" && !control ? "options" : tab;
  const Editor = kind.Editor;

  return (
    <Aside aria-label="Widget settings">
      <Header>
        <strong>
          {widgetName(widget)} <small>{kind.label}</small>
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
        items={[{ key: "options", label: "Options" }, ...(control ? [{ key: "action", label: "Action" }] : [])]}
      />
      {kind.states && <StateStrip layout={layout} widget={widget} ctx={ctx} groupDisabled={groupDisabled} />}
      <Scroll>
        {shown === "options" && <Editor key={widget.id} widget={widget} ctx={ctx} theme={effectiveTheme(layout, ctx)} onPatch={onPatch} />}
        {shown === "options" && kind.text && (
          <PanelSection>
            <h3>Text</h3>
            <FontFields
              key={widget.id}
              font={"font" in widget ? widget.font : undefined}
              onChange={(font, field) => onPatch({ font }, field)}
              inheritLabel={kind.text === "mono" ? "Monospace (default)" : `Layout's (${layoutFamilyName(layout.font)})`}
              inheritSize={layout.font?.size ?? FONT_SIZE.default}
            />
            <Hint>Leave empty to use the layout's text settings{kind.text === "mono" ? " (its size; this widget keeps a monospace font)" : ""}.</Hint>
          </PanelSection>
        )}
        {shown === "action" && kind.ActionEditor && <kind.ActionEditor key={widget.id} widget={widget} ctx={ctx} theme={effectiveTheme(layout, ctx)} onPatch={onPatch} />}
        {/* New controls have no `action` key yet: the panel is where they get one. */}
        {shown === "action" && !kind.ActionEditor && <ActionPanel action={(widget as { action?: InputAction }).action} onPatch={onPatch} />}
      </Scroll>
    </Aside>
  );
}
