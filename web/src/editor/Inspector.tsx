import styled from "@emotion/styled";
import { App } from "antd";
import { useState, type CSSProperties, type ReactNode } from "react";
import { isWidgetHidden } from "../layout/conditions";
import { isWidgetDimmed } from "../layout/groups";
import { effectiveTheme } from "../layout/presets";
import type { Condition, InputAction, Layout, Page } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { isControl, kindKeepsSquare, kindOf, onStateOf, widgetName, withWidgetValues } from "../widgets/registry";
import { ActionPanel } from "./ActionPanel";
import { FONT_SIZE, layoutFamilyName } from "../layout/fonts";
import { Hint, PanelButton, PanelSection, Row, SelectField } from "./controls";
import { ConditionSection } from "./fields";
import { FontFields } from "./FontFields";
import { GroupPanel, MultiPanel } from "./GroupPanel";
import { LayoutGeneral, LayoutStyle } from "./LayoutPanel";
import { MODE_COLORS, type PanelMode } from "./modes";
import { NamedValuesSection, type NamedValuesEdits } from "./NamedValuesSection";
import { deleteSelection, duplicateSelected } from "./commands";
import { deleteGroup, renameWidgetValue, updateWidget } from "./ops";
import { formOf } from "./kinds/registry";
import { PagePanel } from "./PagePanel";
import { PanelHeader, PanelTabs } from "./PanelHeader";
import { ErrorBoundary } from "../components/ErrorBoundary";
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
type LayoutTab = "general" | "style" | "page";

interface Props {
  layout: Layout;
  page: Page;
  ctx: ValueContext;
}

/**
 * The side panel: the selected widget's settings in tabs (Look: how it's drawn; Data: what it reads
 * from the game and when its states apply; Action: what a control sends), a selected group's, a
 * multi-selection's, or the layout's when nothing is selected (General, Style, and Page for the page shown). Each mode has its
 * own header color, so it's clear what a change goes to.
 */
export function Inspector({ layout, page, ctx }: Props) {
  const widget = useEditor(selectedWidget);
  const group = useEditor(selectedGroup);
  const ids = useEditor(selectedIds);
  const groupIds = useEditor(selectedGroupIds);
  const apply = useEditor((s) => s.apply);
  const select = useEditor((s) => s.select);
  const { message } = App.useApp();
  const [tab, setTab] = useState<Tab>("look");
  const [layoutTab, setLayoutTab] = useState<LayoutTab>("general");

  const onTab = (key: string) => setTab(key as Tab);
  const onLayoutTab = (key: string) => setLayoutTab(key as LayoutTab);
  const id = widget?.id;
  const onPatch = (patch: object, field: string) => id && apply((l) => updateWidget(l, id, patch), `${id}:${field}`);
  const duplicate = () => {
    const problem = duplicateSelected();
    if (problem) void message.warning(problem);
  };
  const remove = deleteSelection;
  const deselect = () => select(null);
  const dimmed = widget ? isWidgetDimmed(widget, page.groups, ctx) : false;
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
            { key: "page", label: "Page" },
          ]}
        />
        <Scroll>
          {layoutTab === "general" && <LayoutGeneral layout={layout} ctx={ctx} apply={apply} />}
          {layoutTab === "style" && <LayoutStyle layout={layout} ctx={ctx} apply={apply} />}
          {layoutTab === "page" && <PagePanel layout={layout} page={page} ctx={ctx} apply={apply} />}
        </Scroll>
      </ModeAside>
    );
  }

  const kind = kindOf(widget);
  const control = isControl(widget);
  const form = formOf(widget);
  // Widgets with texts have named values for them (Data tab), even those with nothing else to read.
  const templated = kind.text !== undefined || widget.kind === "lcd";
  // The tab stays as chosen from widget to widget, unless this one doesn't have it.
  const shown: Tab = tab === "action" && !control ? "look" : tab;
  const theme = effectiveTheme(layout, ctx);
  // Its texts' previews show its own values over the layout's.
  const wctx = withWidgetValues(ctx, widget);
  const widgetId = widget.id;
  const onDimmedWhen = (dimmedWhen: Condition | undefined) => onPatch({ dimmedWhen }, "dimmedWhen");
  const onHiddenWhen = (hiddenWhen: Condition | undefined) => onPatch({ hiddenWhen }, "hiddenWhen");
  const valueEdits: NamedValuesEdits = {
    onChange: (namedValues, field) => onPatch({ namedValues }, field),
    onRename: (from, to, values) =>
      apply((l) => {
        const renamed = renameWidgetValue(l, widgetId, from, to);
        return values ? updateWidget(renamed, widgetId, { namedValues: values }) : renamed;
      }),
  };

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
          { key: "data", label: "Data" },
          ...(control ? [{ key: "action", label: "Action" }] : []),
        ]}
      />
      {kind.states && (
        <ErrorBoundary resetKey={widget} fallback={null}>
          <StateStrip layout={layout} widget={widget} ctx={ctx} dimmed={dimmed} />
        </ErrorBoundary>
      )}
      <Scroll>
        {shown === "look" && <form.Look key={widget.id} widget={widget} ctx={wctx} theme={theme} onPatch={onPatch} />}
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
        {shown === "look" && layout.squareCells && (
          <PanelSection>
            <h3>Cell</h3>
            <Row label="Shape">
              {(rowId) => (
                <SelectField
                  id={rowId}
                  value={widget.square === undefined ? "default" : widget.square ? "square" : "fill"}
                  options={[
                    { value: "default", label: `Default (${kindKeepsSquare(widget) ? "square" : "fill"})` },
                    { value: "square", label: "Square" },
                    { value: "fill", label: "Fill its area" },
                  ]}
                  onChange={(shape) => onPatch({ square: shape === "default" ? undefined : shape === "square" }, "square")}
                />
              )}
            </Row>
            <Hint>The layout keeps square cells (General: Square buttons). Square keeps this widget square and centered; fill stretches it over its whole area.</Hint>
          </PanelSection>
        )}
        {shown === "data" && <form.Data key={widget.id} widget={widget} ctx={wctx} theme={theme} onPatch={onPatch} />}
        {shown === "data" && templated && (
          <NamedValuesSection
            key={`values:${widget.id}`}
            values={"namedValues" in widget ? widget.namedValues : undefined}
            ctx={wctx}
            hint={
              <>
                Show one in this widget's texts as <code>{"{name}"}</code> (<code>{"{name:1}"}</code> for 1 decimal), written as set here. The layout's values (layout settings, General) work too;
                one here with the same name wins.
              </>
            }
            {...valueEdits}
          />
        )}
        {shown === "data" && (
          <ConditionSection
            title="Dimmed when"
            hint={`Fades this widget while this matches${control ? ", and it ignores presses" : ""}. Its group can dim it too.${dimmed ? " It is dimmed now." : ""}`}
            value={widget.dimmedWhen}
            onChange={onDimmedWhen}
            ctx={ctx}
            emptyText="Never dimmed. Choose a field to dim it when…"
          />
        )}
        {shown === "data" && (
          <ConditionSection
            title="Hidden when"
            hint={`The viewer leaves this widget out while this matches; its space stays empty. The editor still shows it, faded.${isWidgetHidden(widget, ctx) ? " It is hidden now." : ""}`}
            value={widget.hiddenWhen}
            onChange={onHiddenWhen}
            ctx={ctx}
            emptyText="Never hidden. Choose a field to hide it when…"
          />
        )}
        {shown === "action" && form.Action && <form.Action key={widget.id} widget={widget} ctx={wctx} theme={theme} onPatch={onPatch} />}
        {/* New controls have no `action` key yet: the panel is where they get one. */}
        {shown === "action" && !form.Action && <ActionPanel action={(widget as { action?: InputAction }).action} onState={onStateOf(widget)} ctx={wctx} onPatch={onPatch} />}
      </Scroll>
    </ModeAside>
  );
}
