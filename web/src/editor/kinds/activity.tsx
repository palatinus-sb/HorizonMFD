import { ACTIVITY_PRESETS, EVENT_TYPES, presetOfTypes, type EventType } from "../../layout/activity";
import type { Activity } from "../../layout/types";
import { DEFAULT_EMPTY, shownTypes } from "../../widgets/activity";
import { CheckField, Hint, PanelSection, Row, SelectField } from "../controls";
import { TemplateRow } from "../fields";
import type { EditorProps, KindForm } from "./form";

const LABELS: Record<EventType, string> = {
  contract: "Contracts accepted and ended",
  objective: "Objectives",
  injury: "Injuries",
  vehicle: "Ships and vehicles destroyed (by you, or yours)",
  blueprint: "Blueprints received",
  quantum: "Quantum travel (where you set the course)",
  hangar: "Hangar requests",
  zone: "Armistice and other zones",
  jurisdiction: "Jurisdictions",
};

const CUSTOM = "custom";
const PRESETS = ACTIVITY_PRESETS.map(({ id, label }) => ({ value: id, label }));

function ActivityLook({ widget, ctx, onPatch }: EditorProps<Activity>) {
  return (
    <PanelSection>
      <h3>Activity</h3>
      <TemplateRow label="Title" value={widget.label} onChange={(label) => onPatch({ label }, "label")} placeholder="optional, e.g. ACTIVITY" ctx={ctx} maxLength={24} />
      <TemplateRow label="Without any" value={widget.emptyText} onChange={(emptyText) => onPatch({ emptyText }, "emptyText")} placeholder={DEFAULT_EMPTY} ctx={ctx} maxLength={60} />
    </PanelSection>
  );
}

function ActivityData({ widget, onPatch }: EditorProps<Activity>) {
  const shown = shownTypes(widget);
  const preset = presetOfTypes(shown)?.id ?? CUSTOM;
  const show = (types: readonly EventType[]) => onPatch({ types: presetOfTypes(types) === ACTIVITY_PRESETS[0] ? undefined : [...types] }, "types");
  const pick = (id: string) => {
    const picked = ACTIVITY_PRESETS.find((p) => p.id === id);
    if (picked) show(picked.types);
  };
  return (
    <PanelSection>
      <h3>Events</h3>
      <Row label="Preset">{(id) => <SelectField id={id} value={preset} options={preset === CUSTOM ? [...PRESETS, { value: CUSTOM, label: "Custom" }] : PRESETS} onChange={pick} />}</Row>
      {EVENT_TYPES.map((type) => (
        <CheckField key={type} checked={shown.includes(type)} onChange={(on) => show(EVENT_TYPES.filter((t) => (t === type ? on : shown.includes(t))))} label={LABELS[type]} />
      ))}
      <Hint>Read from the game&apos;s log (log_activity), since the game started. With the game in another language than English, only contracts, objectives, destroyed ships and quantum travel show.</Hint>
    </PanelSection>
  );
}

export const activityForm: KindForm<Activity> = { Look: ActivityLook, Data: ActivityData };
