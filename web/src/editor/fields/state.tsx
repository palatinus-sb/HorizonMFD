import type { Animation, Condition, ToggleState } from "../../layout/types";
import type { ValueContext } from "../../layout/values";
import { ConditionEditor } from "../ConditionEditor";
import { Hint, NumberField, PanelButton, PanelSection, Row, SectionHead, SelectField, type Option } from "../controls";
import { patchState } from "../ops";
import { ColorRow } from "./basic";
import { TemplateRow } from "./template";

const ANIMATIONS: Option<Animation | "">[] = [
  { value: "", label: "None" },
  { value: "pulse", label: "Pulse" },
  { value: "blink", label: "Blink" },
];

/** Which state of a button: active, or processing (checked first, and shown after a press). */
export type StateName = "active" | "processing";

const STATE_TITLES: Record<StateName, string> = { active: "Active", processing: "Processing" };

interface StateLookProps {
  /** Whose state, for a widget with several controls (e.g. "Left switch"). */
  owner?: string;
  name: StateName;
  state: ToggleState | undefined;
  defaultLabel: string;
  defaultColor: string;
  ctx: ValueContext;
  theme?: Record<string, string>;
  /** Undefined once nothing is set (neither a look nor a condition). */
  onChange: (state: ToggleState | undefined, field: string) => void;
  /** Whether the widget has a second line to change. Default: yes. */
  sublabel?: boolean;
}

const stateTitle = (name: StateName, owner?: string) => (owner ? `${owner}: ${STATE_TITLES[name].toLowerCase()}` : STATE_TITLES[name]);

/** When the look shows: by the condition in the Data tab (or, for processing, after a press). */
function stateLookHint(name: StateName, state: ToggleState | undefined): string {
  if (name === "processing") {
    return state?.when
      ? "Shown while the Processing condition (Data tab) matches, and after a press while pending."
      : "Shown after a press while pending (Data tab), or once it has a Processing condition there.";
  }
  return state?.when ? "Shown while the Active condition (Data tab) matches." : "Shown while the Active condition (Data tab) matches. There's none yet: only the preview above shows it.";
}

/** What a button's active or processing state changes (Look tab); unset parts look as in standby. */
export function StateLookSection({ owner, name, state, defaultLabel, defaultColor, ctx, theme, onChange, sublabel = true }: StateLookProps) {
  const set = (patch: Partial<ToggleState>, field: string) => onChange(patchState(state, patch), field);
  const onLabel = (value: string | undefined) => set({ label: value }, "label");
  const onSublabel = (value: string | undefined) => set({ sublabel: value }, "sublabel");
  const onColor = (color: string | undefined) => set({ color }, "color");
  const onAnimation = (animation: Animation | "") => set({ animation: animation || undefined }, "animation");
  const hasLook = state !== undefined && (state.label !== undefined || state.sublabel !== undefined || state.color !== undefined || state.animation !== undefined);
  const reset = () => set({ label: undefined, sublabel: undefined, color: undefined, animation: undefined }, "look");
  return (
    <PanelSection>
      <SectionHead>
        <h3>{stateTitle(name, owner)} look</h3>
        {hasLook && (
          <PanelButton type="button" onClick={reset} title="Look as in standby">
            Reset
          </PanelButton>
        )}
      </SectionHead>
      <Hint>{stateLookHint(name, state)}</Hint>
      <TemplateRow label="Label" value={state?.label} onChange={onLabel} placeholder="as in standby" ctx={ctx} />
      {sublabel && <TemplateRow label="Second line" value={state?.sublabel} onChange={onSublabel} placeholder="as in standby" ctx={ctx} />}
      <ColorRow label="Color" value={state?.color} onChange={onColor} theme={theme} defaultLabel={defaultLabel} defaultColor={defaultColor} />
      <Row label="Animation">{(id) => <SelectField id={id} value={state?.animation ?? ""} options={ANIMATIONS} onChange={onAnimation} />}</Row>
    </PanelSection>
  );
}

interface StateConditionProps {
  owner?: string;
  name: StateName;
  hint: string;
  state: ToggleState | undefined;
  ctx: ValueContext;
  onChange: (state: ToggleState | undefined, field: string) => void;
}

/** When a button's active or processing state applies (Data tab). Its look stays when the condition is removed. */
export function StateConditionSection({ owner, name, hint, state, ctx, onChange }: StateConditionProps) {
  const onWhen = (when: Condition | undefined) => onChange(patchState(state, { when }), "when");
  return (
    <PanelSection>
      <h3>{stateTitle(name, owner)} when</h3>
      <Hint>{hint}</Hint>
      <ConditionEditor value={state?.when} onChange={onWhen} ctx={ctx} emptyText={`Never ${STATE_TITLES[name].toLowerCase()} by a condition. Choose a field to make it ${STATE_TITLES[name].toLowerCase()} when…`} />
    </PanelSection>
  );
}

export function PendingField({ value, onChange }: { value: number | undefined; onChange: (ms: number | undefined) => void }) {
  const onMs = (ms: number | undefined) => onChange(ms || undefined);
  return (
    <PanelSection>
      <h3>Pending after a press</h3>
      <Row label="Timeout (ms)">{(id) => <NumberField id={id} value={value} onChange={onMs} min={0} max={10000} integer placeholder="off" />}</Row>
      <Hint>Shows processing right after a press, until a state's condition changes or this runs out. Gives instant feedback while the game catches up.</Hint>
    </PanelSection>
  );
}
