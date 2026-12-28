import type { Rocker, RockerSwitch } from "../../layout/types";
import { ACTIVE, PROCESSING, STANDBY } from "../../widgets/kind";
import { ActionPanel } from "../ActionPanel";
import { CheckField, PanelSection, Row, SelectField, type Option } from "../controls";
import { AlignRow, ColorRow, PendingField, StateConditionSection, StateLookSection, SteadyField, TemplateRow } from "../fields";
import { replaceAt } from "../listOps";
import type { EditorProps, KindForm } from "./form";

const COUNTS: Option<"1" | "2">[] = [
  { value: "1", label: "One switch" },
  { value: "2", label: "Two switches" },
];

const switchName = (index: number, count: number) => (count === 1 ? "Switch" : index === 0 ? "Left switch" : "Right switch");

function RockerLook({ widget, ctx, theme, onPatch }: EditorProps<Rocker>) {
  const count = widget.switches.length;
  const setSwitch = (index: number, s: RockerSwitch, field: string) => onPatch({ switches: replaceAt(widget.switches, index, s) }, `switches.${index}.${field}`);
  const onCount = (value: "1" | "2") => {
    const n = Number(value);
    if (n === count) return;
    onPatch({ switches: n === 1 ? widget.switches.slice(0, 1) : [...widget.switches, { label: "SW2" }] }, "switches.count");
  };
  return (
    <>
      <PanelSection>
        <h3>Rocker switch</h3>
        <Row label="Switches">{(id) => <SelectField id={id} value={String(count) as "1" | "2"} options={COUNTS} onChange={onCount} />}</Row>
        {count === 1 && <AlignRow value={widget.align} fallback="center" onChange={(align) => onPatch({ align }, "align")} />}
        <ColorRow label="Frame" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Standby" defaultColor={STANDBY} />
        <ColorRow label="On" value={widget.onColor} onChange={(onColor) => onPatch({ onColor }, "onColor")} theme={theme} defaultLabel="Active" defaultColor={ACTIVE} />
      </PanelSection>
      {widget.switches.map((s, i) => {
        const name = switchName(i, count);
        const set = (patch: Partial<RockerSwitch>, field: string) => setSwitch(i, { ...s, ...patch }, field);
        return (
          <div key={i}>
            <PanelSection>
              <h3>{name}</h3>
              <TemplateRow label="Label" value={s.label} onChange={(label) => set({ label: label ?? "" }, "label")} placeholder="e.g. ENG" ctx={ctx} maxLength={8} />
              <CheckField checked={s.armed ?? false} onChange={(armed) => set({ armed: armed || undefined }, "armed")} label="Pip lit in the frame color in standby" />
            </PanelSection>
            <StateLookSection
              owner={name}
              name="active"
              state={s.active}
              defaultLabel="On"
              defaultColor={widget.onColor ?? ACTIVE}
              ctx={ctx}
              theme={theme}
              onChange={(active, field) => set({ active }, `active.${field}`)}
              sublabel={false}
            />
            <StateLookSection
              owner={name}
              name="processing"
              state={s.processing}
              defaultLabel="Processing"
              defaultColor={PROCESSING}
              ctx={ctx}
              theme={theme}
              onChange={(processing, field) => set({ processing }, `processing.${field}`)}
              sublabel={false}
            />
          </div>
        );
      })}
    </>
  );
}

/** Each switch's conditions and pending time. */
function RockerData({ widget, ctx, onPatch }: EditorProps<Rocker>) {
  const count = widget.switches.length;
  return (
    <>
      {widget.switches.map((s, i) => {
        const name = count > 1 ? switchName(i, count) : undefined;
        const set = (patch: Partial<RockerSwitch>, field: string) => onPatch({ switches: replaceAt(widget.switches, i, { ...s, ...patch }) }, `switches.${i}.${field}`);
        return (
          <div key={i}>
            <StateConditionSection owner={name} name="active" hint="Lights the pip and flips the rocker, e.g. the engines on." state={s.active} ctx={ctx} onChange={(active, field) => set({ active }, `active.${field}`)} />
            <StateConditionSection owner={name} name="processing" hint="Checked first; blinks the pip (unless steady)." state={s.processing} ctx={ctx} onChange={(processing, field) => set({ processing }, `processing.${field}`)} />
            <PendingField value={s.pendingTimeoutMs} onChange={(pendingTimeoutMs) => set({ pendingTimeoutMs }, "pendingTimeoutMs")} />
            <PanelSection>
              <SteadyField value={s.steadyProcessing} onChange={(steadyProcessing) => set({ steadyProcessing }, "steadyProcessing")} />
            </PanelSection>
          </div>
        );
      })}
    </>
  );
}

/** Each switch's action, in the Action tab. */
function RockerActions({ widget, ctx, onPatch }: EditorProps<Rocker>) {
  const count = widget.switches.length;
  return (
    <>
      {widget.switches.map((s, i) => (
        <div key={i}>
          {count > 1 && (
            <PanelSection>
              <h3>{switchName(i, count)}</h3>
            </PanelSection>
          )}
          <ActionPanel
            action={s.action}
            onState={s.active?.when}
            ctx={ctx}
            onPatch={({ action }, field) => onPatch({ switches: replaceAt(widget.switches, i, { ...s, action }) }, `switches.${i}.${field}`)}
          />
        </div>
      ))}
    </>
  );
}

export const rockerForm: KindForm<Rocker> = { Look: RockerLook, Data: RockerData, Action: RockerActions };
