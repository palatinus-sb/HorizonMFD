import type { ApKey, LitKey } from "../../layout/types";
import { ACTIVE, PROCESSING, STANDBY } from "../../widgets/kind";
import { CheckField, Hint, PanelSection, Row, SelectField, type Option } from "../controls";
import { ColorRow, PendingField, StateConditionSection, StateLookSection, SteadyField, TemplateHint, TemplateRow } from "../fields";
import type { EditorProps, KindForm } from "./form";

// The physical cockpit keys: the lit-frame key and the autopilot key.

/** The keys' Active and Processing looks, as on the touch button. */
function KeyStateLooks<W extends LitKey | ApKey>({ widget, ctx, theme, onPatch, activeDefault }: EditorProps<W> & { activeDefault: { label: string; color: string } }) {
  const sublabel = widget.kind === "lit-key";
  const patch = onPatch as (p: Partial<LitKey | ApKey>, field: string) => void;
  return (
    <>
      <StateLookSection
        name="active"
        state={widget.active}
        defaultLabel={activeDefault.label}
        defaultColor={activeDefault.color}
        ctx={ctx}
        theme={theme}
        onChange={(active, field) => patch({ active }, `active.${field}`)}
        sublabel={sublabel}
      />
      <StateLookSection
        name="processing"
        state={widget.processing}
        defaultLabel="Processing"
        defaultColor={PROCESSING}
        ctx={ctx}
        theme={theme}
        onChange={(processing, field) => patch({ processing }, `processing.${field}`)}
        sublabel={sublabel}
      />
    </>
  );
}

/** The keys' Data tab: when they're active or processing, the pending time after a press, and whether processing blinks. */
function KeyData<W extends LitKey | ApKey>({ widget, ctx, onPatch }: EditorProps<W>) {
  const patch = onPatch as (p: Partial<LitKey | ApKey>, field: string) => void;
  return (
    <>
      <StateConditionSection name="active" hint="Optional: shows an in-game state, e.g. the shields up." state={widget.active} ctx={ctx} onChange={(active, field) => patch({ active }, `active.${field}`)} />
      <StateConditionSection name="processing" hint="Checked first, e.g. the quantum drive spooling." state={widget.processing} ctx={ctx} onChange={(processing, field) => patch({ processing }, `processing.${field}`)} />
      <PendingField value={widget.pendingTimeoutMs} onChange={(pendingTimeoutMs) => patch({ pendingTimeoutMs }, "pendingTimeoutMs")} />
      <PanelSection>
        <SteadyField value={widget.steadyProcessing} onChange={(steadyProcessing) => patch({ steadyProcessing }, "steadyProcessing")} />
      </PanelSection>
    </>
  );
}

function LitKeyLook(props: EditorProps<LitKey>) {
  const { widget, ctx, theme, onPatch } = props;
  return (
    <>
      <PanelSection>
        <h3>Lit-frame key</h3>
        <TemplateRow label="Legend" value={widget.label} onChange={(label) => onPatch({ label: label ?? "" }, "label")} placeholder="e.g. PING" ctx={ctx} maxLength={12} />
        <TemplateRow label="Second line" value={widget.sublabel} onChange={(sublabel) => onPatch({ sublabel }, "sublabel")} placeholder="optional, e.g. SIL" ctx={ctx} maxLength={12} />
        <TemplateHint />
        <CheckField checked={widget.litLegend ?? false} onChange={(on) => onPatch({ litLegend: on || undefined }, "litLegend")} label="Lit legend (glows in the state's color instead of white paint)" />
        <ColorRow label="Frame" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Standby" defaultColor={STANDBY} />
        <Hint>The frame is dim in standby and glows while held, active or processing.</Hint>
      </PanelSection>
      <KeyStateLooks {...props} activeDefault={{ label: widget.color ? "As the frame" : "Active", color: widget.color ?? ACTIVE }} />
    </>
  );
}

const LIGHTS: Option<NonNullable<ApKey["light"]>>[] = [
  { value: "checker", label: "LED cells (checkered)" },
  { value: "solid", label: "Solid bar" },
];

function ApKeyLook(props: EditorProps<ApKey>) {
  const { widget, ctx, theme, onPatch } = props;
  return (
    <>
      <PanelSection>
        <h3>Autopilot key</h3>
        <TemplateRow label="Legend" value={widget.label} onChange={(label) => onPatch({ label: label ?? "" }, "label")} placeholder="e.g. CMD" ctx={ctx} maxLength={8} />
        <TemplateHint />
        <Row label="Light">{(id) => <SelectField id={id} value={widget.light ?? "checker"} options={LIGHTS} onChange={(light) => onPatch({ light: light === "checker" ? undefined : light }, "light")} />}</Row>
        <ColorRow label="Light color" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Active" defaultColor={ACTIVE} />
        <Hint>The light is dark until the key is active; give it an Active condition in the Data tab.</Hint>
      </PanelSection>
      <KeyStateLooks {...props} activeDefault={{ label: "As the light", color: widget.color ?? ACTIVE }} />
    </>
  );
}

export const litKeyForm: KindForm<LitKey> = { Look: LitKeyLook, Data: KeyData };
export const apKeyForm: KindForm<ApKey> = { Look: ApKeyLook, Data: KeyData };
