import styled from "@emotion/styled";
import type { InputAction, KeyCombo } from "../layout/types";
import { ACTION_KINDS, actionOfKind, actionProblems, EMPTY_COMBO, LIMITS, type ActionKind } from "./actions";
import { Hint, Inline, NumberField, PanelSection, Problems, Row, SelectField, PanelButton, type Option } from "./controls";
import { GameActionFields } from "./GameActionFields";
import { KeyComboField } from "./KeyComboField";
import { useKeyNames } from "./useServerData";

type Choice = ActionKind | "none";

const Step = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border: 1px solid var(--ant-color-border);
  border-radius: var(--ant-border-radius);

  & > header {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--ant-color-text-secondary);
    font-size: 12px;
  }
  & > header > span {
    flex: 1;
  }
`;

type Tap = Extract<InputAction, { kind: "tap" }>;
type LongPress = Extract<InputAction, { kind: "longPress" }>;
type Sequence = Extract<InputAction, { kind: "sequence" }>;

/** What pressing the widget does. Keys and game actions are sent by the PC, see InputService.cs and GameActionService.cs. */
interface Props {
  action: InputAction | undefined;
  onPatch: (patch: { action?: InputAction }, field: string) => void;
}

export function ActionPanel({ action, onPatch }: Props) {
  const { keys, known, error } = useKeyNames();
  const choices: Option<Choice>[] = [
    { value: "none", label: "Nothing (display only)" },
    ...ACTION_KINDS.map(({ kind, label }) => ({ value: kind, label })),
  ];

  const set = (next: InputAction | undefined, field: string) => onPatch({ action: next }, `action.${field}`);
  const onKind = (kind: Choice) => set(kind === "none" ? undefined : actionOfKind(kind, action), "kind");
  const problems = action ? actionProblems(action, known) : [];

  return (
    <PanelSection>
      <h3>When pressed</h3>
      <Row label="Action">{(id) => <SelectField id={id} value={action?.kind ?? "none"} options={choices} onChange={onKind} />}</Row>
      {error && <Hint>Can't load the key names from the PC ({error}).</Hint>}
      {action?.kind === "tap" && <TapFields action={action} keys={keys} onChange={set} />}
      {action?.kind === "hold" && <HoldFields keysValue={action.keys} keys={keys} onChange={set} />}
      {action?.kind === "longPress" && <LongPressFields action={action} keys={keys} onChange={set} />}
      {action?.kind === "sequence" && <SequenceFields action={action} keys={keys} onChange={set} />}
      {action?.kind === "scAction" && <GameActionFields action={action} onChange={set} />}
      {problems.length > 0 && (
        <Problems aria-label="Problems with this action">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </Problems>
      )}
      {action?.kind === "scAction" ? (
        <Hint>HorizonMFD asks the game to do this, whatever your keybinds are. Game actions have to be allowed: the Game setup page shows whether they are.</Hint>
      ) : (
        <Hint>Presses are only sent while Star Citizen is the focused window on the PC, unless Settings → Buttons allows them anytime.</Hint>
      )}
    </PanelSection>
  );
}

interface FieldsProps<T> {
  action: T;
  keys: string[] | null;
  onChange: (action: InputAction, field: string) => void;
}

function TapFields({ action, keys, onChange }: FieldsProps<Tap>) {
  const onKeys = (combo: KeyCombo) => onChange({ ...action, keys: combo }, "keys");
  const onDuration = (durationMs: number | undefined) => onChange(durationMs === undefined ? { kind: "tap", keys: action.keys } : { ...action, durationMs }, "duration");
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
  const onKeys = (combo: KeyCombo) => onChange({ kind: "hold", keys: combo }, "keys");
  return (
    <>
      <KeyComboField value={keysValue} onChange={onKeys} keys={keys} />
      <Hint>The key stays down while the finger is on the button.</Hint>
    </>
  );
}

function LongPressFields({ action, keys, onChange }: FieldsProps<LongPress>) {
  const onTap = (tap: KeyCombo) => onChange({ ...action, tap }, "tap");
  const onLong = (long: KeyCombo) => onChange({ ...action, long }, "long");
  const onThreshold = (thresholdMs: number | undefined) => onChange({ ...action, thresholdMs: thresholdMs ?? 500 }, "threshold");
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
  const setSteps = (steps: Sequence["steps"], field: string) => onChange({ kind: "sequence", steps }, field);
  const add = () => setSteps([...action.steps, { keys: EMPTY_COMBO, delayMs: 100 }], "steps.add");
  return (
    <>
      <Hint>Each key is tapped after its wait. Lifting the finger doesn't stop the sequence.</Hint>
      {action.steps.map((step, i) => (
        <StepFields key={i} index={i} steps={action.steps} keys={keys} onChange={setSteps} />
      ))}
      <Inline>
        <PanelButton type="button" onClick={add} disabled={action.steps.length >= LIMITS.maxSequenceSteps}>
          Add a step
        </PanelButton>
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
  const replace = (patch: Partial<Sequence["steps"][number]>, field: string) => onChange(steps.map((s, i) => (i === index ? { ...s, ...patch } : s)), `steps.${index}.${field}`);
  const onKeys = (combo: KeyCombo) => replace({ keys: combo }, "keys");
  const onDelay = (delayMs: number | undefined) => replace({ delayMs: delayMs ?? 0 }, "delay");
  const move = (to: number) => {
    const next = [...steps];
    [next[index], next[to]] = [next[to], next[index]];
    onChange(next, "steps.move");
  };
  const up = () => move(index - 1);
  const down = () => move(index + 1);
  const remove = () => onChange(steps.filter((_, i) => i !== index), "steps.remove");
  return (
    <Step>
      <header>
        <span>Step {index + 1}</span>
        <PanelButton type="button" onClick={up} disabled={index === 0} aria-label="Move up">
          ↑
        </PanelButton>
        <PanelButton type="button" onClick={down} disabled={index === steps.length - 1} aria-label="Move down">
          ↓
        </PanelButton>
        <PanelButton type="button" onClick={remove} disabled={steps.length === 1} aria-label={`Remove step ${index + 1}`}>
          ×
        </PanelButton>
      </header>
      <Row label="Wait (ms)">{(id) => <NumberField id={id} value={step.delayMs} onChange={onDelay} min={0} max={LIMITS.maxStepDelayMs} integer />}</Row>
      <KeyComboField value={step.keys} onChange={onKeys} keys={keys} label={`Step ${index + 1} key`} />
    </Step>
  );
}
