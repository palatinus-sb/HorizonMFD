import styled from "@emotion/styled";
import { useState, type CSSProperties, type ReactNode } from "react";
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
import { LayoutGeneral, LayoutStyle } from "./LayoutPanel";
import { MODE_COLORS, type PanelMode } from "./modes";
import { deleteGroup, deleteWidget, duplicateWidget, updateWidget } from "./ops";
import { PanelHeader, PanelTabs } from "./PanelHeader";
import { StateStrip } from "./StateStrip";
import { selectedGroup, selectedGroupIds, selectedIds, selectedWidget, useEditor } from "./store";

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

/** The panel in a mode: its color (`--mode-color`) for the header, the tabs and the canvas to share. */
function ModeAside({ mode, label, children }: { mode: PanelMode; label: string; children: ReactNode }) {
  return (
    <Aside aria-label={label} data-mode={mode} style={{ "--mode-color": MODE_COLORS[mode] } as CSSProperties}>
      {children}
    </Aside>
  );
}

type Tab = "look" | "data" | "action";
type LayoutTab = "general" | "style";

interface Props {
  layout: Layout;
  page: Page;
  ctx: ValueContext;
}

/**
 * The side panel: the selected widget's settings in tabs (Look: how it's drawn; Data: what it reads
 * from the game and when its states apply; Action: what a control sends), a selected group's, a
 * multi-selection's, or the layout's when nothing is selected (General and Style). Each mode has its
 * own header color, so it's clear what a change goes to.
 */
export function Inspector({ layout, page, ctx }: Props) {
  const widget = useEditor(selectedWidget);
  const group = useEditor(selectedGroup);
  const ids = useEditor(selectedIds);
  const groupIds = useEditor(selectedGroupIds);
  const apply = useEditor((s) => s.apply);
  const select = useEditor((s) => s.select);
  const [tab, setTab] = useState<Tab>("look");
  const [layoutTab, setLayoutTab] = useState<LayoutTab>("general");

  const onTab = (key: string) => setTab(key as Tab);
  const onLayoutTab = (key: string) => setLayoutTab(key as LayoutTab);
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
  const close = (
    <PanelButton type="button" onClick={deselect} aria-label="Close (Esc)" title="Back to the layout settings (Esc)">
      ×
    </PanelButton>
  );

  if (group) {
    const ungroup = () => {
      apply((l) => deleteGroup(l, group.id));
      select(null);
    };
    return (
      <ModeAside mode="group" label="Group settings">
        <PanelHeader mode="group" title={group.title || group.id} tag="Group">
          <PanelButton type="button" onClick={ungroup} title="Removes the frame; the widgets stay (Del)">
            Ungroup
          </PanelButton>
          {close}
        </PanelHeader>
        <Scroll>
          <GroupPanel layout={layout} page={page} group={group} ctx={ctx} />
        </Scroll>
      </ModeAside>
    );
  }

  if (ids.length + groupIds.length > 1) {
    const count = (n: number, one: string) => (n === 0 ? null : `${n} ${one}${n === 1 ? "" : "s"}`);
    const title = [count(ids.length, "widget"), count(groupIds.length, "group")].filter(Boolean).join(", ");
    return (
      <ModeAside mode="selection" label="Selection">
        <PanelHeader mode="selection" title={title} tag="Selection">
          {close}
        </PanelHeader>
        <Scroll>
          <MultiPanel layout={layout} page={page} ids={ids} groupIds={groupIds} />
        </Scroll>
      </ModeAside>
    );
  }

  if (!widget) {
    return (
      <ModeAside mode="layout" label="Layout settings">
        <PanelHeader mode="layout" title={layout.name.trim() || "Untitled layout"} tag="Layout" />
        <PanelTabs
          centered
          activeKey={layoutTab}
          onChange={onLayoutTab}
          items={[
            { key: "general", label: "General" },
            { key: "style", label: "Style" },
          ]}
        />
        <Scroll>
          {layoutTab === "general" && <LayoutGeneral layout={layout} apply={apply} />}
          {layoutTab === "style" && <LayoutStyle layout={layout} ctx={ctx} apply={apply} />}
        </Scroll>
      </ModeAside>
    );
  }

  const kind = kindOf(widget);
  const control = isControl(widget);
  const DataEditor = kind.DataEditor;
  // The tab stays as chosen from widget to widget, unless this one doesn't have it.
  const shown: Tab = (tab === "action" && !control) || (tab === "data" && !DataEditor) ? "look" : tab;
  const LookEditor = kind.LookEditor;
  const theme = effectiveTheme(layout, ctx);

  return (
    <ModeAside mode="widget" label="Widget settings">
      <PanelHeader mode="widget" title={widgetName(widget) || kind.label} tag={kind.label}>
        <PanelButton type="button" onClick={duplicate} title="Duplicate (Ctrl+D)">
          Duplicate
        </PanelButton>
        <PanelButton type="button" onClick={remove} title="Delete (Del)">
          Delete
        </PanelButton>
        {close}
      </PanelHeader>
      <PanelTabs
        centered
        activeKey={shown}
        onChange={onTab}
        items={[
          { key: "look", label: "Look" },
          ...(DataEditor ? [{ key: "data", label: "Data" }] : []),
          ...(control ? [{ key: "action", label: "Action" }] : []),
        ]}
      />
      {kind.states && <StateStrip layout={layout} widget={widget} ctx={ctx} groupDisabled={groupDisabled} />}
      <Scroll>
        {shown === "look" && <LookEditor key={widget.id} widget={widget} ctx={ctx} theme={theme} onPatch={onPatch} />}
        {shown === "look" && kind.text && (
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
        {shown === "data" && DataEditor && <DataEditor key={widget.id} widget={widget} ctx={ctx} theme={theme} onPatch={onPatch} />}
        {shown === "action" && kind.ActionEditor && <kind.ActionEditor key={widget.id} widget={widget} ctx={ctx} theme={theme} onPatch={onPatch} />}
        {/* New controls have no `action` key yet: the panel is where they get one. */}
        {shown === "action" && !kind.ActionEditor && <ActionPanel action={(widget as { action?: InputAction }).action} onPatch={onPatch} />}
      </Scroll>
    </ModeAside>
  );
}
