import styled from "@emotion/styled";
import { gameActionsOf, isRiskyAction, pressesKeys } from "../layout/gameAction";
import type { Condition, InputAction, KeyCombo, SequenceStep } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { ACTION_KINDS, actionOfKind, actionProblems, EMPTY_COMBO, LIMITS, type ActionKind } from "./actions";
import { Hint, Inline, NumberField, PanelSection, Problems, Row, SelectField, PanelButton, type Option } from "./controls";
import { ActionListHints, ActionSelect, GameActionFields } from "./GameActionFields";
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
  /** When the button shows its function as on, if it has a lit state (registry.ts, onStateOf). */
  onState: Condition | undefined;
  ctx: ValueContext;
  onPatch: (patch: { action?: InputAction }, field: string) => void;
}

export function ActionPanel({ action, onState, ctx, onPatch }: Props) {
  const { keys, known, error } = useKeyNames();
  const choices: Option<Choice>[] = [
    { value: "none", label: "Nothing (display only)" },
    ...ACTION_KINDS.map(({ kind, label }) => ({ value: kind, label })),
  ];

  const set = (next: InputAction | undefined, field: string) => onPatch({ action: next }, `action.${field}`);
  const onKind = (kind: Choice) => set(kind === "none" ? undefined : actionOfKind(kind, action), "kind");
  const problems = action ? actionProblems(action, known, onState !== undefined) : [];

  return (
    <PanelSection>
      <h3>When pressed</h3>
      <Row label="Action">{(id) => <SelectField id={id} value={action?.kind ?? "none"} options={choices} onChange={onKind} />}</Row>
      {error && <Hint>Can't load the key names from the PC ({error}).</Hint>}
      {action?.kind === "tap" && <TapFields action={action} keys={keys} onChange={set} />}
      {action?.kind === "hold" && <HoldFields keysValue={action.keys} keys={keys} onChange={set} />}
      {action?.kind === "longPress" && <LongPressFields action={action} keys={keys} onChange={set} />}
      {action?.kind === "sequence" && <SequenceFields action={action} keys={keys} onChange={set} />}
      {action?.kind === "scAction" && <GameActionFields action={action} onState={onState} ctx={ctx} onChange={set} />}
      {problems.length > 0 && (
        <Problems aria-label="Problems with this action">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </Problems>
      )}
      {gameActionsOf(action).length > 0 && (
        <Hint>HorizonMFD asks the game to do {action?.kind === "sequence" ? "these actions" : "this"}, whatever your keybinds are. Game actions have to be allowed: the Game setup page shows whether they are.</Hint>
      )}
      {(!action || pressesKeys(action)) && <Hint>Presses are only sent while Star Citizen is the focused window on the PC, unless Settings → Buttons allows them anytime.</Hint>}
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
  // One more of the same kind as the last.
  const last = action.steps.at(-1);
  const add = () => setSteps([...action.steps, last && "action" in last ? { action: "", delayMs: 500 } : { keys: EMPTY_COMBO, delayMs: 100 }], "steps.add");
  const names = gameActionsOf(action);
  return (
    <>
      <Hint>Each step taps a key or triggers a Star Citizen action, after its wait. Lifting the finger doesn't stop the sequence; a step that can't be sent does.</Hint>
      {action.steps.map((step, i) => (
        <StepFields key={i} index={i} steps={action.steps} keys={keys} onChange={setSteps} />
      ))}
      {names.length > 0 && <ActionListHints names={names} />}
      {names.some(isRiskyAction) && <Hint>A step here can't be undone in the game, and a sequence doesn't ask to be confirmed. A button of its own can.</Hint>}
      <Inline>
        <PanelButton type="button" onClick={add} disabled={action.steps.length >= LIMITS.maxSequenceSteps}>
          Add a step
        </PanelButton>
      </Inline>
    </>
  );
}

type StepKind = "key" | "action";

const STEP_KINDS: Option<StepKind>[] = [
  { value: "key", label: "A key" },
  { value: "action", label: "A Star Citizen action" },
];

interface StepProps {
  index: number;
  steps: Sequence["steps"];
  keys: string[] | null;
  onChange: (steps: Sequence["steps"], field: string) => void;
}

function StepFields({ index, steps, keys, onChange }: StepProps) {
  const step = steps[index];
  const { delayMs } = step;
  const replace = (next: SequenceStep, field: string) => onChange(steps.map((s, i) => (i === index ? next : s)), `steps.${index}.${field}`);
  const onKeys = (keys: KeyCombo) => replace({ keys, delayMs }, "keys");
  const onAction = (action: string) => replace({ action, delayMs }, "action");
  const onKind = (kind: StepKind) => replace(kind === "action" ? { action: "", delayMs } : { keys: EMPTY_COMBO, delayMs }, "kind");
  const onDelay = (ms: number | undefined) => replace({ ...step, delayMs: ms ?? 0 }, "delay");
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
      <Row label="Wait (ms)">{(id) => <NumberField id={id} value={delayMs} onChange={onDelay} min={0} max={LIMITS.maxStepDelayMs} integer />}</Row>
      <Row label="Sends">{(id) => <SelectField id={id} value={"action" in step ? "action" : "key"} options={STEP_KINDS} onChange={onKind} />}</Row>
      {"action" in step ? (
        <Row label="Does">{(id) => <ActionSelect id={id} value={step.action} onChange={onAction} />}</Row>
      ) : (
        <KeyComboField value={step.keys} onChange={onKeys} keys={keys} label={`Step ${index + 1} key`} />
      )}
    </Step>
  );
}
