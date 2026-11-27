import styled from "@emotion/styled";
import { defaultColor, resolveWidget } from "../layout/states";
import type { Animation, Condition, IconRef, StateLook, Widget, WidgetState, WidgetStates } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { ThemeColorPicker } from "./ColorField";
import { ConditionEditor } from "./ConditionEditor";
import { IconField } from "./IconField";
import type { WidgetPatch } from "./ContentPanel";
import { Hint, Inline, NumberField, PanelSection, Row, SelectField, PanelButton, TextField, type Option } from "./controls";
import { withPatch } from "./ops";
import { STATE_LABELS } from "./StateStrip";

const Current = styled.strong`
  color: var(--ant-color-text);
  font-size: 13px;

  &[data-state="active"] {
    color: var(--ant-color-success);
  }
  &[data-state="processing"] {
    color: var(--ant-color-warning);
  }
`;

type RuleState = "processing" | "active";

const RULE_STATES: Array<{ key: RuleState; title: string; hint: string }> = [
  { key: "processing", title: "Processing", hint: "Optional. Checked first, e.g. landing gear moving or the quantum drive spooling." },
  { key: "active", title: "Active", hint: "Checked next, e.g. gear down or lights on." },
];

const ANIMATIONS: Option<Animation | "">[] = [
  { value: "", label: "None" },
  { value: "pulse", label: "Pulse" },
  { value: "blink", label: "Blink" },
];

interface Props {
  widget: Widget;
  ctx: ValueContext;
  theme?: Record<string, string>;
  /** Whether the widget's group is dimmed right now. */
  groupDisabled: boolean;
  onPatch: (patch: WidgetPatch, field: string) => void;
}

/** True when nothing is left that a `states` object would hold. */
const isEmpty = (states: WidgetStates) => Object.keys(states).length === 0;

/**
 * The widget's states (docs/PLAN.md 2.5.3). Buttons: a standby look and a pressed look (while
 * held). Toggles: a condition and a look for processing and active, the standby look, and the pending
 * timeout after a press. The side panel's state preview (StateStrip) shows any state on the canvas.
 */
export function StatesPanel({ widget, ctx, theme, groupDisabled, onPatch }: Props) {
  const states = widget.states ?? {};
  const live = resolveWidget(widget, ctx, { groupDisabled }).state;

  const setStates = (patch: Partial<WidgetStates>, field: string) => {
    const next = withPatch(states, patch);
    onPatch({ states: isEmpty(next) ? undefined : next }, `states.${field}`);
  };

  const onIdle = (look: StateLook | undefined) => setStates({ idle: look }, "idle");
  const onPressed = (look: StateLook | undefined) => setStates({ pressed: look }, "pressed");
  const onPending = (ms: number | undefined) => setStates({ pendingTimeoutMs: ms || undefined }, "pending");
  const toggle = widget.type === "toggle";

  return (
    <>
      <PanelSection>
        <h3>Now</h3>
        {toggle && (
          <Inline>
            <span>Live state:</span>
            <Current data-state={live}>{STATE_LABELS[live]}</Current>
            {groupDisabled && <Hint>(its group is dimmed)</Hint>}
          </Inline>
        )}
        {!toggle && groupDisabled && <Hint>Its group is dimmed: presses are ignored.</Hint>}
        <Hint>Click a state in the preview at the top to show it on the canvas; click it again for the live state. The preview doesn't change the layout.</Hint>
      </PanelSection>

      {toggle &&
        RULE_STATES.map((s) => <RuleSection key={s.key} state={s.key} title={s.title} hint={s.hint} states={states} ctx={ctx} theme={theme} setStates={setStates} />)}

      <PanelSection>
        <h3>Standby</h3>
        <Hint>
          {toggle ? "When no other state matches." : "When not pressed."} Leave fields empty to use the Content tab as it is.
        </Hint>
        <LookFields state="idle" look={states.idle} onChange={onIdle} theme={theme} />
      </PanelSection>

      {!toggle && (
        <PanelSection>
          <h3>Pressed</h3>
          <Hint>While the button is held down. Its frame lights up in its color.</Hint>
          <LookFields state="pressed" look={states.pressed} onChange={onPressed} theme={theme} />
        </PanelSection>
      )}

      {toggle && (
        <PanelSection>
          <h3>Pending after a press</h3>
          <Row label="Timeout (ms)">{(id) => <NumberField id={id} value={states.pendingTimeoutMs} onChange={onPending} min={0} max={10000} integer placeholder="off" />}</Row>
          <Hint>Shows processing right after a press, until a state condition changes or this runs out. Gives instant feedback while the game catches up.</Hint>
        </PanelSection>
      )}
    </>
  );
}

interface RuleSectionProps {
  state: RuleState;
  title: string;
  hint: string;
  states: WidgetStates;
  ctx: ValueContext;
  theme?: Record<string, string>;
  setStates: (patch: Partial<WidgetStates>, field: string) => void;
}

function RuleSection({ state, title, hint, states, ctx, theme, setStates }: RuleSectionProps) {
  const rule = states[state];
  const onWhen = (when: Condition | undefined) => {
    // A state needs a condition: removing the last rule removes the state.
    setStates({ [state]: when ? { ...rule, when } : undefined }, `${state}.when`);
  };
  const onLook = (look: StateLook | undefined) => rule && setStates({ [state]: { ...look, when: rule.when } }, `${state}.look`);
  const remove = () => setStates({ [state]: undefined }, state);

  return (
    <PanelSection>
      <h3>{title}</h3>
      <Inline>
        <Hint>{hint}</Hint>
        {rule && (
          <PanelButton type="button" onClick={remove} title={`Remove the ${title.toLowerCase()} state`}>
            Remove
          </PanelButton>
        )}
      </Inline>
      <ConditionEditor value={rule?.when} onChange={onWhen} ctx={ctx} emptyText={`Not used. Choose a field to make it ${title.toLowerCase()} when…`} />
      {rule && <LookFields state={state} look={rule} onChange={onLook} theme={theme} />}
    </PanelSection>
  );
}

/** Only the look's own fields: a rule's `when` is kept by the caller. */
function lookOf(look: StateLook | undefined): StateLook {
  if (!look) return {};
  const { text, subtitle, icon, color, animation } = look;
  return withPatch({} as StateLook, { text, subtitle, icon, color, animation });
}

interface LookProps {
  state: WidgetState;
  look: StateLook | undefined;
  /** Undefined when every field is empty. */
  onChange: (look: StateLook | undefined) => void;
  theme?: Record<string, string>;
}

/** A state's look: what it changes from the widget's base text and icon, its frame color and animation. */
function LookFields({ state, look, onChange, theme }: LookProps) {
  const current = lookOf(look);
  const set = (patch: Partial<StateLook>) => {
    const next = withPatch(current, patch);
    onChange(Object.keys(next).length > 0 ? next : undefined);
  };
  const onText = (text: string | undefined) => set({ text });
  const onSubtitle = (subtitle: string | undefined) => set({ subtitle });
  const onIcon = (icon: IconRef | undefined) => set({ icon });
  const onAnimation = (animation: Animation | "") => set({ animation: animation || undefined });
  const onColor = (color: string | undefined) => set({ color });

  return (
    <>
      <Row label="Text">{(id) => <TextField id={id} value={current.text} onChange={onText} placeholder="as in Content" />}</Row>
      <Row label="Subtitle">{(id) => <TextField id={id} value={current.subtitle} onChange={onSubtitle} placeholder="as in Content" />}</Row>
      <IconField value={current.icon} onChange={onIcon} noneLabel="As in Content" />
      <Row label="Color">
        {() => <ThemeColorPicker value={current.color} onChange={onColor} theme={theme} defaultLabel={state === "processing" ? "Processing" : "Standby"} defaultColor={defaultColor(state)} />}
      </Row>
      <Row label="Animation">{(id) => <SelectField id={id} value={current.animation ?? ""} options={ANIMATIONS} onChange={onAnimation} />}</Row>
    </>
  );
}
