import styled from "@emotion/styled";
import { useCallback, type MouseEvent } from "react";
import { resolveWidget } from "../layout/states";
import { INTERACTIVE_TYPES, type Animation, type Condition, type IconRef, type StateLook, type Widget, type WidgetState, type WidgetStates, type WidgetStyle } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { ColorField } from "./ColorField";
import { ConditionEditor } from "./ConditionEditor";
import { IconField } from "./IconField";
import type { WidgetPatch } from "./ContentPanel";
import { Hint, Inline, NumberField, PanelSection, Row, SelectField, SmallButton, TextField, type Option } from "./controls";
import { withPatch } from "./ops";
import { useEditor } from "./store";

const Current = styled.strong`
  color: #e6edf3;
  font-size: 13px;

  &[data-state="active"] {
    color: #3dd68c;
  }
  &[data-state="processing"] {
    color: #f5a524;
  }
  &[data-state="disabled"] {
    color: #7d8590;
  }
`;

const PreviewButtons = styled(Inline)`
  flex-wrap: wrap;
`;

type RuleState = "disabled" | "processing" | "active";

const RULE_STATES: Array<{ key: RuleState; title: string; hint: string }> = [
  { key: "disabled", title: "Disabled", hint: "Checked first. Presses are ignored, e.g. while not seated in a vehicle." },
  { key: "processing", title: "Processing", hint: "Checked next, e.g. landing gear moving or the quantum drive spooling." },
  { key: "active", title: "Active", hint: "Checked last, e.g. gear down. The glow color shows in this state." },
];

const PREVIEWS: Array<{ state: WidgetState | null; label: string }> = [
  { state: null, label: "Live" },
  { state: "idle", label: "Idle" },
  { state: "active", label: "Active" },
  { state: "processing", label: "Processing" },
  { state: "disabled", label: "Disabled" },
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
 * The widget's states (docs/PLAN.md 2.5.3): a condition and a look for disabled, processing and
 * active, the idle look, and the pending timeout after a press. A preview shows any state on the
 * canvas.
 */
export function StatesPanel({ widget, ctx, theme, groupDisabled, onPatch }: Props) {
  const states = widget.states ?? {};
  const preview = useEditor((s) => (s.preview?.id === widget.id ? s.preview.state : null));
  const setPreview = useEditor((s) => s.setPreview);
  const live = resolveWidget(widget, ctx, undefined, groupDisabled).state;

  const setStates = useCallback(
    (patch: Partial<WidgetStates>, field: string) => {
      const next = withPatch(states, patch);
      onPatch({ states: isEmpty(next) ? undefined : next }, `states.${field}`);
    },
    [states, onPatch],
  );

  const onPreview = useCallback(
    (e: MouseEvent<HTMLButtonElement>) => {
      const state = (e.currentTarget.dataset.state || null) as WidgetState | null;
      setPreview(state ? { id: widget.id, state } : null);
    },
    [setPreview, widget.id],
  );

  const onIdle = useCallback((look: StateLook | undefined) => setStates({ idle: look }, "idle"), [setStates]);
  const onPending = useCallback((ms: number | undefined) => setStates({ pendingTimeoutMs: ms || undefined }, "pending"), [setStates]);
  const interactive = INTERACTIVE_TYPES.includes(widget.type);

  return (
    <>
      <PanelSection>
        <h3>Now</h3>
        <Inline>
          <span>Live state:</span>
          <Current data-state={live}>{live}</Current>
          {groupDisabled && <Hint>(its group is dimmed)</Hint>}
        </Inline>
        <PreviewButtons role="group" aria-label="Preview a state on the canvas">
          {PREVIEWS.map((p) => (
            <SmallButton key={p.label} type="button" data-state={p.state ?? ""} aria-pressed={preview === p.state} onClick={onPreview}>
              {p.label}
            </SmallButton>
          ))}
        </PreviewButtons>
        <Hint>The preview only changes the canvas, not the layout.</Hint>
      </PanelSection>

      {RULE_STATES.map((s) => (
        <RuleSection key={s.key} state={s.key} title={s.title} hint={s.hint} states={states} ctx={ctx} theme={theme} setStates={setStates} />
      ))}

      <PanelSection>
        <h3>Idle</h3>
        <Hint>When no other state matches. Leave empty to use the Content and Look tabs as they are.</Hint>
        <LookFields look={states.idle} onChange={onIdle} theme={theme} />
      </PanelSection>

      {(interactive || states.pendingTimeoutMs !== undefined) && (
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
  const onWhen = useCallback(
    (when: Condition | undefined) => {
      // A state needs a condition: removing the last rule removes the state.
      setStates({ [state]: when ? { ...rule, when } : undefined }, `${state}.when`);
    },
    [rule, state, setStates],
  );
  const onLook = useCallback(
    (look: StateLook | undefined) => rule && setStates({ [state]: { ...look, when: rule.when } }, `${state}.look`),
    [rule, state, setStates],
  );
  const remove = useCallback(() => setStates({ [state]: undefined }, state), [state, setStates]);

  return (
    <PanelSection>
      <h3>{title}</h3>
      <Inline>
        <Hint>{hint}</Hint>
        {rule && (
          <SmallButton type="button" onClick={remove} title={`Remove the ${title.toLowerCase()} state`}>
            Remove
          </SmallButton>
        )}
      </Inline>
      <ConditionEditor value={rule?.when} onChange={onWhen} ctx={ctx} emptyText={`Not used. Choose a field to make it ${title.toLowerCase()} when…`} />
      {rule && <LookFields look={rule} onChange={onLook} theme={theme} />}
    </PanelSection>
  );
}

/** Only the look's own fields: a rule's `when` is kept by the caller. */
function lookOf(look: StateLook | undefined): StateLook {
  if (!look) return {};
  const { text, subtitle, icon, style, animation } = look;
  return withPatch({} as StateLook, { text, subtitle, icon, style, animation });
}

interface LookProps {
  look: StateLook | undefined;
  /** Undefined when every field is empty. */
  onChange: (look: StateLook | undefined) => void;
  theme?: Record<string, string>;
}

/** A state's look: what it changes from the widget's base text, icon, colors and animation. */
function LookFields({ look, onChange, theme }: LookProps) {
  const current = lookOf(look);
  const style = current.style ?? {};
  const set = useCallback(
    (patch: Partial<StateLook>) => {
      const next = withPatch(current, patch);
      onChange(Object.keys(next).length > 0 ? next : undefined);
    },
    [current, onChange],
  );
  const setStyle = useCallback(
    (patch: Partial<WidgetStyle>) => {
      const next = withPatch(style, patch);
      set({ style: Object.keys(next).length > 0 ? next : undefined });
    },
    [style, set],
  );
  const onText = useCallback((text: string | undefined) => set({ text }), [set]);
  const onSubtitle = useCallback((subtitle: string | undefined) => set({ subtitle }), [set]);
  const onIcon = useCallback((icon: IconRef | undefined) => set({ icon }), [set]);
  const onAnimation = useCallback((animation: Animation | "") => set({ animation: animation || undefined }), [set]);
  const onBackground = useCallback((background: string | undefined) => setStyle({ background }), [setStyle]);
  const onForeground = useCallback((foreground: string | undefined) => setStyle({ foreground }), [setStyle]);
  const onBorder = useCallback((border: string | undefined) => setStyle({ border }), [setStyle]);
  const onGlow = useCallback((glow: string | undefined) => setStyle({ glow }), [setStyle]);

  return (
    <>
      <Row label="Text">{(id) => <TextField id={id} value={current.text} onChange={onText} placeholder="as in Content" />}</Row>
      <Row label="Subtitle">{(id) => <TextField id={id} value={current.subtitle} onChange={onSubtitle} placeholder="as in Content" />}</Row>
      <IconField value={current.icon} onChange={onIcon} noneLabel="As in Content" />
      <Row label="Background">{(id) => <ColorField id={id} value={style.background} onChange={onBackground} theme={theme} placeholder="as in Look" />}</Row>
      <Row label="Text and icon">{(id) => <ColorField id={id} value={style.foreground} onChange={onForeground} theme={theme} placeholder="as in Look" />}</Row>
      <Row label="Border">{(id) => <ColorField id={id} value={style.border} onChange={onBorder} theme={theme} placeholder="as in Look" />}</Row>
      <Row label="Glow">{(id) => <ColorField id={id} value={style.glow} onChange={onGlow} theme={theme} placeholder="as in Look" />}</Row>
      <Row label="Animation">{(id) => <SelectField id={id} value={current.animation ?? ""} options={ANIMATIONS} onChange={onAnimation} />}</Row>
    </>
  );
}
