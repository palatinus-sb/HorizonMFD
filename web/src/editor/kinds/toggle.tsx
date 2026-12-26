import type { Toggle } from "../../layout/types";
import { OFF, ON } from "../../widgets/toggle";
import { CheckField, PanelSection, Row, SelectField, type Option } from "../controls";
import { ColorRow, ConditionSection, PendingField, TemplateHint, TemplateRow } from "../fields";
import type { EditorProps, KindForm } from "./form";

const SIDES: Option<NonNullable<Toggle["labelSide"]>>[] = [
  { value: "right", label: "Right of the box" },
  { value: "left", label: "Left of the box" },
  { value: "above", label: "Above the box" },
  { value: "below", label: "Below the box" },
];

function ToggleLook({ widget, ctx, theme, onPatch }: EditorProps<Toggle>) {
  return (
    <PanelSection>
      <h3>Toggle</h3>
      <TemplateRow label="Label" value={widget.label} onChange={(label) => onPatch({ label }, "label")} placeholder="optional, e.g. LIGHTS" ctx={ctx} />
      <TemplateHint />
      <Row label="Label side">{(id) => <SelectField id={id} value={widget.labelSide ?? "right"} options={SIDES} onChange={(side) => onPatch({ labelSide: side === "right" ? undefined : side }, "labelSide")} />}</Row>
      <CheckField checked={widget.spread === true} onChange={(on) => onPatch({ spread: on || undefined }, "spread")} label="Label and box at opposite edges (else together in the middle)" />
      <ColorRow label="On" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Text" defaultColor={ON} />
      <ColorRow label="Off" value={widget.offColor} onChange={(offColor) => onPatch({ offColor }, "offColor")} theme={theme} defaultLabel="Not sent" defaultColor={OFF} />
    </PanelSection>
  );
}

function ToggleData({ widget, ctx, onPatch }: EditorProps<Toggle>) {
  return (
    <>
      <ConditionSection
        title="On when"
        hint="Shows what the game says, e.g. lights on or gear down."
        value={widget.on}
        onChange={(on) => onPatch({ on }, "on")}
        ctx={ctx}
        emptyText="Never on. Choose a field to turn it on when…"
      />
      <ConditionSection
        title="Processing when"
        hint="Checked first, e.g. the gear moving. The square pulses."
        value={widget.processing}
        onChange={(processing) => onPatch({ processing }, "processing")}
        ctx={ctx}
        emptyText="Never processing by a condition. Choose a field to make it processing when…"
      />
      <PendingField value={widget.pendingTimeoutMs} onChange={(pendingTimeoutMs) => onPatch({ pendingTimeoutMs }, "pendingTimeoutMs")} />
    </>
  );
}

export const toggleForm: KindForm<Toggle> = { Look: ToggleLook, Data: ToggleData };
