import styled from "@emotion/styled";
import { useCallback, useMemo } from "react";
import type { InputAction, KeyCombo } from "../layout/types";
import { ACTION_KINDS, actionOfKind, actionProblems, EMPTY_COMBO, LIMITS, type ActionKind } from "./actions";
import type { PanelProps } from "./ContentPanel";
import { Hint, Inline, NumberField, PanelSection, Problems, Row, SelectField, SmallButton, type Option } from "./controls";
import { KeyComboField } from "./KeyComboField";
import { useKeyNames } from "./useServerData";

type Choice = ActionKind | "none";

const Step = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border: 1px solid #2a313b;
  border-radius: 6px;

  & > header {
    display: flex;
    align-items: center;
    gap: 6px;
    color: #9aa5b1;
    font-size: 12px;
  }
  & > header > span {
    flex: 1;
  }
`;

type Tap = Extract<InputAction, { kind: "tap" }>;
type LongPress = Extract<InputAction, { kind: "longPress" }>;
type Sequence = Extract<InputAction, { kind: "sequence" }>;

/** What pressing the widget does on the PC (docs/PLAN.md 2.7). The keys run on the PC, see InputService.cs. */
export function ActionPanel({ widget, onPatch }: Pick<PanelProps, "widget" | "onPatch">) {
  const action = widget.action;
  const { keys, known, error } = useKeyNames();
  const choices = useMemo<Option<Choice>[]>(
    () => [
      { value: "none", label: "Nothing (display only)" },
      ...ACTION_KINDS.map(({ kind, label }) => ({ value: kind, label: kind === "scAction" ? `${label} (with keybinds, later)` : label, disabled: kind === "scAction" && action?.kind !== "scAction" })),
    ],
    [action?.kind],
  );

  const set = useCallback((next: InputAction | undefined, field: string) => onPatch({ action: next }, `action.${field}`), [onPatch]);
  const onKind = useCallback((kind: Choice) => set(kind === "none" ? undefined : actionOfKind(kind, action), "kind"), [action, set]);
  const problems = useMemo(() => (action ? actionProblems(action, known) : []), [action, known]);

  return (
    <PanelSection>
      <h3>When pressed</h3>
      <Row label="Action">{(id) => <SelectField id={id} value={action?.kind ?? "none"} options={choices} onChange={onKind} />}</Row>
      {error && <Hint>Can't load the key names from the PC ({error}).</Hint>}
      {action?.kind === "tap" && <TapFields action={action} keys={keys} onChange={set} />}
      {action?.kind === "hold" && <HoldFields keysValue={action.keys} keys={keys} onChange={set} />}
      {action?.kind === "longPress" && <LongPressFields action={action} keys={keys} onChange={set} />}
      {action?.kind === "sequence" && <SequenceFields action={action} keys={keys} onChange={set} />}
      {action?.kind === "scAction" && <Hint>Star Citizen action “{action.action}”: these work once keybinds are supported. Pick a key for now.</Hint>}
      {problems.length > 0 && (
        <Problems aria-label="Problems with this action">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </Problems>
      )}
      <Hint>Presses go to Star Citizen only while it is the focused window on the PC.</Hint>
    </PanelSection>
  );
}

interface FieldsProps<T> {
  action: T;
  keys: string[] | null;
  onChange: (action: InputAction, field: string) => void;
}

function TapFields({ action, keys, onChange }: FieldsProps<Tap>) {
  const onKeys = useCallback((combo: KeyCombo) => onChange({ ...action, keys: combo }, "keys"), [action, onChange]);
  const onDuration = useCallback(
    (durationMs: number | undefined) => onChange(durationMs === undefined ? { kind: "tap", keys: action.keys } : { ...action, durationMs }, "duration"),
    [action, onChange],
  );
  return (
    <>
      <KeyComboField value={action.keys} onChange={onKeys} keys={keys} />
      <Row label="Held for (ms)">
        {(id) => <NumberField id={id} value={action.durationMs} onChange={onDuration} min={0} max={LIMITS.maxTapMs} integer placeholder={`${LIMITS.minHoldMs} (shortest)`} />}
      </Row>
    </>
  );
}

function HoldFields({ keysValue, keys, onChange }: { keysValue: KeyCombo; keys: string[] | null; onChange: (action: InputAction, field: string) => void }) {
  const onKeys = useCallback((combo: KeyCombo) => onChange({ kind: "hold", keys: combo }, "keys"), [onChange]);
  return (
    <>
      <KeyComboField value={keysValue} onChange={onKeys} keys={keys} />
      <Hint>The key stays down while the finger is on the button.</Hint>
    </>
  );
}

function LongPressFields({ action, keys, onChange }: FieldsProps<LongPress>) {
  const onTap = useCallback((tap: KeyCombo) => onChange({ ...action, tap }, "tap"), [action, onChange]);
  const onLong = useCallback((long: KeyCombo) => onChange({ ...action, long }, "long"), [action, onChange]);
  const onThreshold = useCallback((thresholdMs: number | undefined) => onChange({ ...action, thresholdMs: thresholdMs ?? 500 }, "threshold"), [action, onChange]);
  return (
    <>
      <Hint>A short press taps the first key; holding it past the time holds the second until released.</Hint>
      <KeyComboField value={action.tap} onChange={onTap} keys={keys} label="Short press" />
      <Row label="Long after (ms)">
        {(id) => <NumberField id={id} value={action.thresholdMs} onChange={onThreshold} min={LIMITS.minThresholdMs} max={LIMITS.maxThresholdMs} integer />}
      </Row>
      <KeyComboField value={action.long} onChange={onLong} keys={keys} label="Long press" />
    </>
  );
}

function SequenceFields({ action, keys, onChange }: FieldsProps<Sequence>) {
  const setSteps = useCallback((steps: Sequence["steps"], field: string) => onChange({ kind: "sequence", steps }, field), [onChange]);
  const add = useCallback(() => setSteps([...action.steps, { keys: EMPTY_COMBO, delayMs: 100 }], "steps.add"), [action.steps, setSteps]);
  return (
    <>
      <Hint>Each key is tapped after its wait. Lifting the finger doesn't stop the sequence.</Hint>
      {action.steps.map((step, i) => (
        <StepFields key={i} index={i} steps={action.steps} keys={keys} onChange={setSteps} />
      ))}
      <Inline>
        <SmallButton type="button" onClick={add} disabled={action.steps.length >= LIMITS.maxSequenceSteps}>
          Add a step
        </SmallButton>
      </Inline>
    </>
  );
}

interface StepProps {
  index: number;
  steps: Sequence["steps"];
  keys: string[] | null;
  onChange: (steps: Sequence["steps"], field: string) => void;
}

function StepFields({ index, steps, keys, onChange }: StepProps) {
  const step = steps[index];
  const replace = useCallback(
    (patch: Partial<Sequence["steps"][number]>, field: string) => onChange(steps.map((s, i) => (i === index ? { ...s, ...patch } : s)), `steps.${index}.${field}`),
    [steps, index, onChange],
  );
  const onKeys = useCallback((combo: KeyCombo) => replace({ keys: combo }, "keys"), [replace]);
  const onDelay = useCallback((delayMs: number | undefined) => replace({ delayMs: delayMs ?? 0 }, "delay"), [replace]);
  const move = useCallback(
    (to: number) => {
      const next = [...steps];
      [next[index], next[to]] = [next[to], next[index]];
      onChange(next, "steps.move");
    },
    [steps, index, onChange],
  );
  const up = useCallback(() => move(index - 1), [move, index]);
  const down = useCallback(() => move(index + 1), [move, index]);
  const remove = useCallback(() => onChange(steps.filter((_, i) => i !== index), "steps.remove"), [steps, index, onChange]);
  return (
    <Step>
      <header>
        <span>Step {index + 1}</span>
        <SmallButton type="button" onClick={up} disabled={index === 0} aria-label="Move up">
          ↑
        </SmallButton>
        <SmallButton type="button" onClick={down} disabled={index === steps.length - 1} aria-label="Move down">
          ↓
        </SmallButton>
        <SmallButton type="button" onClick={remove} disabled={steps.length === 1} aria-label={`Remove step ${index + 1}`}>
          ×
        </SmallButton>
      </header>
      <Row label="Wait (ms)">{(id) => <NumberField id={id} value={step.delayMs} onChange={onDelay} min={0} max={LIMITS.maxStepDelayMs} integer />}</Row>
      <KeyComboField value={step.keys} onChange={onKeys} keys={keys} label={`Step ${index + 1} key`} />
    </Step>
  );
}
