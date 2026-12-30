import { DEFAULT_EVENT_TYPES, EVENT_TYPES, type EventType } from "../../layout/activity";
import type { Activity } from "../../layout/types";
import { DEFAULT_EMPTY, shownTypes } from "../../widgets/activity";
import { CheckField, Hint, PanelSection } from "../controls";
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

const isDefault = (types: EventType[]) => types.length === DEFAULT_EVENT_TYPES.length && types.every((type) => DEFAULT_EVENT_TYPES.includes(type));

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
  const toggle = (type: EventType, on: boolean) => {
    const types = EVENT_TYPES.filter((t) => (t === type ? on : shown.includes(t)));
    onPatch({ types: isDefault(types) ? undefined : types }, "types");
  };
  return (
    <PanelSection>
      <h3>Events</h3>
      {EVENT_TYPES.map((type) => (
        <CheckField key={type} checked={shown.includes(type)} onChange={(on) => toggle(type, on)} label={LABELS[type]} />
      ))}
      <Hint>Read from the game&apos;s log (log_activity), since the game started. With the game in another language than English, only contracts, objectives, destroyed ships and quantum travel show.</Hint>
    </PanelSection>
  );
}

export const activityForm: KindForm<Activity> = { Look: ActivityLook, Data: ActivityData };
