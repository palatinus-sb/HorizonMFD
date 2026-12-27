import { Select } from "antd";
import { actionLabel, categoryLabel, categoryOrder, CONFIRM_DEFAULT_MS, defaultConfirm, isRiskyAction, type GameAction } from "../layout/gameAction";
import type { ActionConfirm, InputAction } from "../layout/types";
import { LIMITS } from "./actions";
import { Hint, NumberField, Row, SelectField, type Option } from "./controls";
import { useGameActions, type GameActionInfo } from "./useServerData";

// A button's Star Citizen action: which one, how long the game holds it (the few that can be), and
// whether the button asks to be confirmed.

const CONFIRM_CHOICES: Option<ActionConfirm["mode"] | "none">[] = [
  { value: "none", label: "No: one press sends it" },
  { value: "hold", label: "Hold the button" },
  { value: "tap", label: "Tap a second time" },
];

interface ActionOption {
  value: string;
  label: string;
}

interface ActionGroup {
  label: string;
  options: ActionOption[];
}

/** The actions by category, in the picker's order. */
export function actionGroups(actions: readonly GameActionInfo[]): ActionGroup[] {
  const byCategory = new Map<string, ActionOption[]>();
  for (const { name, category } of actions) {
    const options = byCategory.get(category) ?? [];
    options.push({ value: name, label: actionLabel(name) });
    byCategory.set(category, options);
  }
  return [...byCategory.entries()]
    .sort(([a], [b]) => categoryOrder(a) - categoryOrder(b))
    .map(([category, options]) => ({ label: categoryLabel(category), options: options.sort((a, b) => a.label.localeCompare(b.label)) }));
}

/** Whether an action (or a whole category) matches a search: each word is in its label or name. */
export function matchesSearch(search: string, option: { label?: unknown; value?: unknown } | undefined): boolean {
  const text = `${String(option?.label ?? "")} ${String(option?.value ?? "")}`.toLowerCase();
  return search.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

/** The action with another one chosen: what only fitted the previous one goes, and one that can't be undone asks to be confirmed. */
export function withAction(action: GameAction, name: string, holdable: boolean): GameAction {
  const confirm = isRiskyAction(name) ? (action.confirm ?? defaultConfirm(name)) : isRiskyAction(action.action) ? undefined : action.confirm;
  return { kind: "scAction", action: name, ...(holdable && action.holdMs !== undefined && { holdMs: action.holdMs }), ...(confirm && { confirm }) };
}

interface Props {
  action: GameAction;
  onChange: (action: InputAction, field: string) => void;
}

export function GameActionFields({ action, onChange }: Props) {
  const { data, error } = useGameActions();
  const actions = data?.actions ?? [];
  const chosen = actions.find((a) => a.name === action.action);
  const missing = data !== null && action.action !== "" && !chosen;
  const { confirm, holdMs } = action;

  const onAction = (name: string) => onChange(withAction(action, name, actions.some((a) => a.name === name && a.holdable)), "action");
  const onHold = (ms: number | undefined) => {
    const { holdMs: _, ...rest } = action;
    onChange(ms === undefined ? rest : { ...rest, holdMs: ms }, "hold");
  };
  const onConfirm = (mode: ActionConfirm["mode"] | "none") => {
    const { confirm: _, ...rest } = action;
    onChange(mode === "none" ? rest : { ...rest, confirm: { mode } }, "confirm");
  };
  const onConfirmMs = (ms: number | undefined) => {
    if (confirm) onChange({ ...action, confirm: ms === undefined ? { mode: confirm.mode } : { mode: confirm.mode, ms } }, "confirm.ms");
  };

  return (
    <>
      <Row label="Does">
        {(id) => (
          <Select<string>
            id={id}
            value={action.action || undefined}
            placeholder={data || error ? "Search the game's actions…" : "Loading the game's actions…"}
            options={missing ? [{ value: action.action, label: actionLabel(action.action) }, ...actionGroups(actions)] : actionGroups(actions)}
            onChange={onAction}
            showSearch={{ filterOption: matchesSearch }}
            popupMatchSelectWidth={false}
            style={{ width: "100%", minWidth: 0 }}
          />
        )}
      </Row>
      {error && <Hint>Can't load the game's actions from the PC ({error}).</Hint>}
      {missing && (
        <Hint>
          {data.source === "game" ? "The running Star Citizen version" : "The list that came with HorizonMFD"} doesn't have <code>{action.action}</code>. The button only works in a version that does.
        </Hint>
      )}
      {data?.source === "bundled" && <Hint>This is the list that came with HorizonMFD. While you're in the game, it's the game's own.</Hint>}
      {(chosen?.holdable || holdMs !== undefined) && (
        <Row label="Held for (ms)">{(id) => <NumberField id={id} value={holdMs} onChange={onHold} min={LIMITS.minActionHoldMs} max={LIMITS.maxActionHoldMs} integer placeholder="A short press" />}</Row>
      )}
      <Row label="Confirm">{(id) => <SelectField id={id} value={confirm?.mode ?? "none"} options={CONFIRM_CHOICES} onChange={onConfirm} />}</Row>
      {confirm && (
        <Row label={confirm.mode === "hold" ? "Hold for (ms)" : "Within (ms)"}>
          {(id) => <NumberField id={id} value={confirm.ms} onChange={onConfirmMs} min={LIMITS.minConfirmMs} max={LIMITS.maxConfirmMs} integer placeholder={String(CONFIRM_DEFAULT_MS[confirm.mode])} />}
        </Row>
      )}
      {!confirm && isRiskyAction(action.action) && <Hint>This can't be undone in the game, and a single touch sends it.</Hint>}
    </>
  );
}
