import { isGroupDisabled, widgetsInGroup } from "../layout/groups";
import { FRAME_INSET } from "../layout/spacing";
import type { Condition, Group, GroupFrame, Layout, Page } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { ColorField } from "./ColorField";
import { ConditionEditor } from "./ConditionEditor";
import { Hint, Inline, NumberField, PanelSection, Row, SelectField, PanelButton, TextField, type Option } from "./controls";
import { deleteGroup, groupBoxFor, groupWidgets, updateGroup, withPatch } from "./ops";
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
  const select = useEditor((s) => s.select);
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
  const onDisabledWhen = (disabledWhen: Condition | undefined) => patch({ disabledWhen }, "disabledWhen");
  const ungroup = () => {
    apply((l) => deleteGroup(l, id));
    select(null);
  };
  const selectMembers = useEditor((s) => s.selectWidgets);
  const members = widgetsInGroup(group, page.widgets);
  const pickMembers = () => selectMembers(members.map((w) => w.id));
  const dimmed = isGroupDisabled(group, ctx);
  const { w, h } = group.position;

  return (
    <>
      <PanelSection>
        <h3>Group</h3>
        <Hint>
          {w}×{h} cells, {members.length} widget{members.length === 1 ? "" : "s"} inside. Drag an empty spot inside it to move it with its widgets; its handles
          resize the frame only.
        </Hint>
        <Inline>
          <PanelButton type="button" onClick={pickMembers} disabled={members.length === 0}>
            Select its widgets
          </PanelButton>
          <PanelButton type="button" onClick={ungroup} title="Removes the frame; the widgets stay (Del)">
            Ungroup
          </PanelButton>
        </Inline>
      </PanelSection>
      <PanelSection>
        <h3>Frame</h3>
        <Row label="Title">{(fid) => <TextField id={fid} value={group.title} onChange={onTitle} placeholder="e.g. LANDING" maxLength={40} />}</Row>
        <Row label="Title at">{(fid) => <SelectField id={fid} value={group.titlePlacement ?? "top-left"} options={PLACEMENTS} onChange={onPlacement} />}</Row>
        <Row label="Frame">{(fid) => <SelectField id={fid} value={group.frame} options={FRAMES} onChange={onFrame} />}</Row>
        <Row label="Fill">{(fid) => <ColorField id={fid} value={group.style?.background} onChange={onBackground} theme={layout.theme} />}</Row>
        <Row label="Frame color">{(fid) => <ColorField id={fid} value={group.style?.border} onChange={onBorder} theme={layout.theme} />}</Row>
        <Row label="Padding (px)">
          {(fid) => <NumberField id={fid} value={group.style?.padding} onChange={onPadding} min={0} max={40} integer placeholder={String(FRAME_INSET[group.frame])} />}
        </Row>
        <Hint>
          Padding is the space between the frame and its widgets; empty uses the frame's own. The grid widens the gaps around a group to make room, so
          frames never overlap. The frame styles get their designed looks with the widget looks; for now they all draw as a line.
        </Hint>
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
}

/** Several widgets selected: group them, or delete them. */
export function MultiPanel({ layout, page, ids }: MultiProps) {
  const apply = useEditor((s) => s.apply);
  const select = useEditor((s) => s.select);
  const selectGroup = useEditor((s) => s.selectGroup);
  const box = groupBoxFor(page, layout.grid, ids);
  const group = () => {
    const result = groupWidgets(useEditor.getState().layout!, page.id, ids);
    if (!result) return;
    apply(() => result.layout);
    selectGroup(result.id);
  };
  const clear = () => select(null);

  return (
    <PanelSection>
      <h3>{ids.length} widgets selected</h3>
      <Hint>Ctrl- or Shift-click widgets to add them to the selection or take them out.</Hint>
      <Inline>
        <PanelButton type="button" onClick={group} disabled={!box}>
          Group
        </PanelButton>
        <PanelButton type="button" onClick={clear}>
          Clear selection
        </PanelButton>
      </Inline>
      {!box && <Hint>They can't be grouped here: a frame around them would overlap another group.</Hint>}
      <Hint>Del deletes them all.</Hint>
    </PanelSection>
  );
}
