import { isGroupDisabled, widgetsInGroup } from "../layout/groups";
import { effectiveTheme } from "../layout/presets";
import { borderWidth, FRAME_BORDER, FRAME_INSET, MAX_BORDER } from "../layout/spacing";
import { layoutFamilyName } from "../layout/fonts";
import type { Condition, Group, GroupFrame, Layout, Page, TextFont } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { ColorField } from "./ColorField";
import { ConditionEditor } from "./ConditionEditor";
import { CheckField, Hint, Inline, NumberField, PanelSection, Row, SelectField, PanelButton, TextField, type Option } from "./controls";
import { ColorRow } from "./fields";
import { FontFields } from "./FontFields";
import { groupBoxFor, groupWidgets, updateGroup, withPatch } from "./ops";
import { useEditor } from "./store";

type Placement = NonNullable<Group["titlePlacement"]>;
type GroupPatch = Partial<Omit<Group, "id" | "position">>;

const FRAMES: Option<GroupFrame>[] = [
  { value: "line", label: "Line" },
  { value: "none", label: "None (fill only)" },
  { value: "chamfer", label: "Chamfer (cut corners)" },
  { value: "brackets", label: "Brackets (corner ticks)" },
  { value: "plate", label: "Plate (metal panel)" },
  { value: "hazard", label: "Hazard stripes" },
];

const PLACEMENTS: Option<Placement>[] = [
  { value: "top-left", label: "Top left" },
  { value: "top-center", label: "Top center" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "inside", label: "Inside" },
];

interface GroupProps {
  layout: Layout;
  page: Page;
  group: Group;
  ctx: ValueContext;
}

/** A selected group (docs/PLAN.md 2.5.5): title, frame, colors, and when it dims its widgets. */
export function GroupPanel({ layout, page, group, ctx }: GroupProps) {
  const apply = useEditor((s) => s.apply);
  const id = group.id;
  const patch = (p: GroupPatch, field: string) => apply((l) => updateGroup(l, id, p), `${id}:${field}`);

  const onTitle = (title: string | undefined) => patch({ title }, "title");
  const onPlacement = (titlePlacement: Placement) => patch({ titlePlacement: titlePlacement === "top-left" ? undefined : titlePlacement }, "titlePlacement");
  const onFrame = (frame: GroupFrame) => patch({ frame }, "frame");
  const setStyle = (p: Partial<NonNullable<Group["style"]>>, field: string) => {
    const next = withPatch(group.style ?? {}, p);
    patch({ style: Object.keys(next).length > 0 ? next : undefined }, `style.${field}`);
  };
  const onBackground = (background: string | undefined) => setStyle({ background }, "background");
  const onBorder = (border: string | undefined) => setStyle({ border }, "border");
  const onPadding = (padding: number | undefined) => setStyle({ padding }, "padding");
  const onBorderWidth = (n: number | undefined) => setStyle({ borderWidth: n === FRAME_BORDER[group.frame] ? undefined : n }, "borderWidth");
  const onDisabledWhen = (disabledWhen: Condition | undefined) => patch({ disabledWhen }, "disabledWhen");
  const onFont = (font: TextFont | undefined, field: string) => patch({ font }, field);
  const onTitleColor = (titleColor: string | undefined) => patch({ titleColor }, "titleColor");
  const onTitleUpper = (upper: boolean) => patch({ titleUpper: upper || undefined }, "titleUpper");
  const onEvenGaps = (on: boolean) => patch({ evenGaps: on || undefined }, "evenGaps");
  const selectMembers = useEditor((s) => s.selectWidgets);
  const members = widgetsInGroup(group, page.widgets);
  const pickMembers = () => selectMembers(members.map((w) => w.id), [group.id]);
  const dimmed = isGroupDisabled(group, ctx);
  const { w, h } = group.position;
  const theme = effectiveTheme(layout, ctx);

  return (
    <>
      <PanelSection>
        <h3>Group</h3>
        <Hint>
          {w}×{h} cells, {members.length} widget{members.length === 1 ? "" : "s"} inside. Drag an empty spot inside it to move it with its widgets; its handles
          resize the frame only.
        </Hint>
        <Inline>
          <PanelButton type="button" onClick={pickMembers} disabled={members.length === 0} title="Selects the group and its widgets, to move or delete them together">
            Select with its widgets
          </PanelButton>
        </Inline>
      </PanelSection>
      <PanelSection>
        <h3>Frame</h3>
        <Row label="Frame">{(fid) => <SelectField id={fid} value={group.frame} options={FRAMES} onChange={onFrame} />}</Row>
        <Row label="Fill">{(fid) => <ColorField id={fid} value={group.style?.background} onChange={onBackground} theme={theme} />}</Row>
        <Row label="Frame color">{(fid) => <ColorField id={fid} value={group.style?.border} onChange={onBorder} theme={theme} />}</Row>
        {group.frame !== "none" && (
          <Row label={group.frame === "hazard" ? "Stripes (px)" : group.frame === "brackets" ? "Ticks (px)" : "Border (px)"}>
            {(fid) => <NumberField id={fid} value={group.style?.borderWidth} onChange={onBorderWidth} min={0} max={MAX_BORDER} integer placeholder={String(FRAME_BORDER[group.frame])} />}
          </Row>
        )}
        <Row label="Padding (px)">
          {(fid) => <NumberField id={fid} value={group.style?.padding} onChange={onPadding} min={0} max={40} integer placeholder={String(Math.max(FRAME_INSET[group.frame], borderWidth(group) + 4))} />}
        </Row>
        <CheckField checked={group.evenGaps ?? false} onChange={onEvenGaps} label="Even gaps between its widgets" />
        <Hint>
          Padding is the space between the frame and its widgets; empty uses the frame's own. The grid widens the gaps around a group to make room, so
          frames never overlap. Rows and columns run across the whole page, so that can leave a group's own gaps uneven: even gaps widens the narrower
          ones to match its widest. Hazard stripes use the theme's processing color unless a frame color is set.
        </Hint>
      </PanelSection>
      <PanelSection>
        <h3>Title</h3>
        <Row label="Text">{(fid) => <TextField id={fid} value={group.title} onChange={onTitle} placeholder="e.g. LANDING" maxLength={40} />}</Row>
        <Row label="At">{(fid) => <SelectField id={fid} value={group.titlePlacement ?? "top-left"} options={PLACEMENTS} onChange={onPlacement} />}</Row>
        <ColorRow label="Color" value={group.titleColor} onChange={onTitleColor} theme={theme} defaultLabel="Dim text" defaultColor="var(--theme-muted)" />
        <CheckField checked={group.titleUpper ?? false} onChange={onTitleUpper} label="Capitals, spaced out (stencil)" />
        <FontFields key={group.id} font={group.font} onChange={onFont} inheritLabel={`Layout's (${layoutFamilyName(layout.font)})`} inheritSize={100} />
      </PanelSection>
      <PanelSection>
        <h3>Dimmed when</h3>
        <Hint>While this matches, the group and every widget inside are dimmed and their presses are ignored.{dimmed ? " It matches now." : ""}</Hint>
        <ConditionEditor value={group.disabledWhen} onChange={onDisabledWhen} ctx={ctx} emptyText="Never. Choose a field to dim it when…" />
      </PanelSection>
    </>
  );
}

interface MultiProps {
  layout: Layout;
  page: Page;
  ids: readonly string[];
  /** Groups in the selection: they move along, but can't be grouped. */
  groupIds: readonly string[];
}

/** Several widgets (and groups) selected: move them together, group the widgets, or delete them. */
export function MultiPanel({ layout, page, ids, groupIds }: MultiProps) {
  const apply = useEditor((s) => s.apply);
  const select = useEditor((s) => s.select);
  const selectGroup = useEditor((s) => s.selectGroup);
  const hasGroups = groupIds.length > 0;
  const box = hasGroups ? null : groupBoxFor(page, layout.grid, ids);
  const group = () => {
    const result = groupWidgets(useEditor.getState().layout!, page.id, ids);
    if (!result) return;
    apply(() => result.layout);
    selectGroup(result.id);
  };
  const clear = () => select(null);

  return (
    <PanelSection>
      <Hint>
        Ctrl- or Shift-click widgets, or a group's empty space, to add them to the selection or take them out. Drag any of them, or use the arrow keys,
        to move them all together; groups take their widgets along.
      </Hint>
      <Inline>
        <PanelButton type="button" onClick={group} disabled={!box}>
          Group
        </PanelButton>
        <PanelButton type="button" onClick={clear}>
          Clear selection
        </PanelButton>
      </Inline>
      {hasGroups ? (
        <Hint>Groups can't go inside a group: take them out of the selection to group the widgets.</Hint>
      ) : (
        !box && <Hint>They can't be grouped here: a frame around them would overlap another group.</Hint>
      )}
      <Hint>{hasGroups ? "Del deletes the widgets and ungroups the groups (their widgets stay)." : "Del deletes them all."}</Hint>
    </PanelSection>
  );
}
