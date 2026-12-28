import type { TouchButton } from "../../layout/types";
import { ACTIVE, PROCESSING, STANDBY } from "../../widgets/kind";
import { PanelSection } from "../controls";
import { ColorRow, PendingField, StateConditionSection, StateLookSection, TemplateHint, TemplateRow } from "../fields";
import { IconField } from "../IconField";
import type { EditorProps, KindForm } from "./form";

function TouchLook({ widget, ctx, theme, onPatch }: EditorProps<TouchButton>) {
  return (
    <>
      <PanelSection>
        <h3>Touch button</h3>
        <TemplateRow label="Label" value={widget.label} onChange={(label) => onPatch({ label: label ?? "" }, "label")} placeholder="e.g. GEAR" ctx={ctx} />
        <TemplateRow label="Second line" value={widget.sublabel} onChange={(sublabel) => onPatch({ sublabel }, "sublabel")} placeholder="e.g. UP" ctx={ctx} />
        <TemplateHint />
        <IconField value={widget.icon} onChange={(icon) => onPatch({ icon }, "icon")} />
        <ColorRow label="Frame" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Standby" defaultColor={STANDBY} />
        <ColorRow label="Held" value={widget.pressedColor} onChange={(pressedColor) => onPatch({ pressedColor }, "pressedColor")} theme={theme} defaultLabel="As active" defaultColor={widget.active?.color ?? widget.color ?? ACTIVE} />
      </PanelSection>
      <StateLookSection name="active" state={widget.active} defaultLabel={widget.color ? "As the frame" : "Active"} defaultColor={widget.color ?? ACTIVE} ctx={ctx} theme={theme} onChange={(active, field) => onPatch({ active }, `active.${field}`)} />
      <StateLookSection name="processing" state={widget.processing} defaultLabel="Processing" defaultColor={PROCESSING} ctx={ctx} theme={theme} onChange={(processing, field) => onPatch({ processing }, `processing.${field}`)} />
    </>
  );
}

function TouchData({ widget, ctx, onPatch }: EditorProps<TouchButton>) {
  return (
    <>
      <StateConditionSection name="active" hint="Optional: shows an in-game state, e.g. gear down or lights on." state={widget.active} ctx={ctx} onChange={(active, field) => onPatch({ active }, `active.${field}`)} />
      <StateConditionSection
        name="processing"
        hint="Checked first, e.g. the gear moving or the quantum drive spooling."
        state={widget.processing}
        ctx={ctx}
        onChange={(processing, field) => onPatch({ processing }, `processing.${field}`)}
      />
      <PendingField value={widget.pendingTimeoutMs} onChange={(pendingTimeoutMs) => onPatch({ pendingTimeoutMs }, "pendingTimeoutMs")} />
    </>
  );
}

export const touchButtonForm: KindForm<TouchButton> = { Look: TouchLook, Data: TouchData };
