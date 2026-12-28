import styled from "@emotion/styled";
import { Select, type RefSelectProps } from "antd";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { actionLabel, categoryLabel, categoryOrder, CONFIRM_DEFAULT_MS, defaultConfirm, gameActionsOf, isRiskyAction, type GameAction } from "../layout/gameAction";
import { evaluate } from "../layout/conditions";
import type { ActionConfirm, Condition, InputAction } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { LIMITS } from "./actions";
import { ConditionEditor } from "./ConditionEditor";
import { Hint, NumberField, Row, SelectField, type Option } from "./controls";
import { searchItems } from "./search";
import { useGameActions, type GameActionInfo } from "./useServerData";

// A button's Star Citizen action: which one, another for while its function is on, how long the game
// holds it (the few that can be), and whether the button asks to be confirmed.

const WHILE_ON_CHOICES: Option<"same" | "other">[] = [
  { value: "same", label: "The same" },
  { value: "other", label: "Another action" },
];

const CONFIRM_CHOICES: Option<ActionConfirm["mode"] | "none">[] = [
  { value: "none", label: "No: one press sends it" },
  { value: "hold", label: "Hold the button" },
  { value: "tap", label: "Tap a second time" },
];

/** The heading over what a search found by more than the label, with a line above it. */
const Separator = styled.div`
  padding-top: 6px;
  border-top: 1px solid var(--ant-color-split);
`;

/** A search result: the label, and what else tells it apart. */
const Result = styled.span`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;

  & > small {
    color: var(--ant-color-text-tertiary);
    font-size: 11px;
  }
`;

interface ActionOption {
  value: string;
  label: string;
  /** Beside the label in search results, where the category headings are gone. */
  note?: string;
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

/** The actions a search finds: by label with their category, and by the game's name or the category with that name. */
export function findActions(groups: readonly ActionGroup[], search: string): { byLabel: ActionOption[]; others: ActionOption[] } {
  const all = groups.flatMap(({ label: group, options }) => options.map((option) => ({ ...option, group })));
  const { byLabel, others } = searchItems(all, search, ({ label, value, group }) => ({ label, keywords: value, group }));
  return {
    byLabel: byLabel.map(({ group, ...option }) => ({ ...option, note: group })),
    others: others.map(({ group, ...option }) => ({ ...option, note: `${group} · ${option.value}` })),
  };
}

/** What the picker lists: the categories, or a search's results with the label matches first. */
function actionOptions(groups: ActionGroup[], search: string) {
  if (search.trim() === "") return groups;
  const { byLabel, others } = findActions(groups, search);
  if (byLabel.length === 0 || others.length === 0) return [...byLabel, ...others];
  return [...byLabel, { label: <Separator>Other matches</Separator>, options: others }];
}

function renderOption({ data }: { data: { label?: ReactNode; note?: string } }) {
  if (!data.note) return data.label;
  return (
    <Result>
      {data.label}
      <small>{data.note}</small>
    </Result>
  );
}

/** The action with another one chosen: what only fitted the previous one goes, and one that can't be undone asks to be confirmed. */
export function withAction(action: GameAction, name: string, holdable: boolean): GameAction {
  const confirm = isRiskyAction(name) ? (action.confirm ?? defaultConfirm(name)) : isRiskyAction(action.action) ? undefined : action.confirm;
  return {
    kind: "scAction",
    action: name,
    ...(action.offAction !== undefined && { offAction: action.offAction }),
    ...(action.onWhen && { onWhen: action.onWhen }),
    ...(holdable && action.holdMs !== undefined && { holdMs: action.holdMs }),
    ...(confirm && { confirm }),
  };
}

/** The action with another one for while its function is on, or undefined for the same one either way. */
export function withOffAction(action: GameAction, name: string | undefined, holdable: boolean): GameAction {
  const { offAction: _, onWhen, holdMs, ...rest } = action;
  if (name === undefined) return { ...rest, ...(holdMs !== undefined && { holdMs }) };
  // The time applies to both, and the game refuses it for one it can't hold.
  return { ...rest, offAction: name, ...(onWhen && { onWhen }), ...(holdable && holdMs !== undefined && { holdMs }) };
}

interface ActionSelectProps {
  id: string;
  value: string;
  onChange: (name: string, holdable: boolean) => void;
}

/**
 * The select's value during a search. With an action chosen, it would highlight the first result whose
 * game name starts with the search instead of the best one. It takes only an empty list for no value:
 * undefined keeps the last one, and null counts as one.
 */
const NO_VALUE = [] as unknown as string;

/** One of the game's actions, by searching. */
export function ActionSelect({ id, value, onChange }: ActionSelectProps) {
  const { data, error } = useGameActions();
  const [search, setSearch] = useState("");
  const select = useRef<RefSelectProps>(null);
  // The list opens scrolled to the chosen action, and would stay there with the best matches out of sight.
  useEffect(() => {
    if (search) select.current?.scrollTo({ index: 0, align: "top" });
  }, [search]);
  const actions = data?.actions ?? [];
  const groups = actionGroups(actions);
  const known = value === "" || actions.some((a) => a.name === value);
  const options = actionOptions(groups, search);
  // The select clears its own search text when it closes, without onSearch.
  const onOpenChange = (open: boolean) => {
    if (!open) setSearch("");
  };
  const onPick = (name: string) => onChange(name, actions.some((a) => a.name === name && a.holdable));
  return (
    <Select<string>
      ref={select}
      id={id}
      value={search ? NO_VALUE : value || undefined}
      placeholder={data || error ? "Search the game's actions…" : "Loading the game's actions…"}
      options={known || search ? options : [{ value, label: actionLabel(value) }, ...options]}
      optionRender={renderOption}
      onChange={onPick}
      onOpenChange={onOpenChange}
      showSearch={{ filterOption: false, onSearch: setSearch }}
      popupMatchSelectWidth={false}
      style={{ width: "100%", minWidth: 0 }}
    />
  );
}

/** What there is to say about the list, and about an action that isn't in it. */
export function ActionListHints({ names }: { names: string[] }) {
  const { data, error } = useGameActions();
  const missing = data ? names.filter((name) => name !== "" && !data.actions.some((a) => a.name === name)) : [];
  return (
    <>
      {error && <Hint>Can't load the game's actions from the PC ({error}).</Hint>}
      {data && missing.length > 0 && (
        <Hint>
          {data.source === "game" ? "The running Star Citizen version" : "The list that came with HorizonMFD"} doesn't have <code>{missing.join(", ")}</code>. The button only works in a version that does.
        </Hint>
      )}
      {data?.source === "bundled" && <Hint>This is the list that came with HorizonMFD. While you're in the game, it's the game's own.</Hint>}
    </>
  );
}

interface Props {
  action: GameAction;
  /** When the button shows its function as on, if it has a lit state. */
  onState: Condition | undefined;
  ctx: ValueContext;
  onChange: (action: InputAction, field: string) => void;
}

export function GameActionFields({ action, onState, ctx, onChange }: Props) {
  const { data } = useGameActions();
  const chosen = data?.actions.find((a) => a.name === action.action);
  const { confirm, holdMs, offAction, onWhen } = action;
  const names = gameActionsOf(action);
  const when = onWhen ?? onState;

  const onAction = (name: string, holdable: boolean) => onChange(withAction(action, name, holdable), "action");
  // Its time stays until another action is chosen.
  const onWhileOn = (choice: "same" | "other") => onChange(withOffAction(action, choice === "other" ? "" : undefined, true), "offAction");
  const onOffAction = (name: string, holdable: boolean) => onChange(withOffAction(action, name, holdable), "offAction");
  const onOnWhen = (condition: Condition | undefined) => {
    const { onWhen: _, ...rest } = action;
    onChange(condition ? { ...rest, onWhen: condition } : rest, "onWhen");
  };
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
      <Row label="Does">{(id) => <ActionSelect id={id} value={action.action} onChange={onAction} />}</Row>
      <Row label="While it's on">{(id) => <SelectField id={id} value={offAction === undefined ? "same" : "other"} options={WHILE_ON_CHOICES} onChange={onWhileOn} />}</Row>
      {offAction !== undefined && (
        <>
          <Row label="Does then">{(id) => <ActionSelect id={id} value={offAction} onChange={onOffAction} />}</Row>
          <Hint>
            {onWhen ? "It's on when this matches." : onState ? "It's on when the button shows it is (Data tab), unless you choose something else here." : "Choose what says it's on."}
            {when && ` Right now it's ${evaluate(when, ctx) ? "on" : "off"}.`} A state the game doesn't report counts as off.
          </Hint>
          <ConditionEditor value={onWhen} onChange={onOnWhen} ctx={ctx} emptyText={onState ? "As the button shows" : "Choose a field…"} />
        </>
      )}
      <ActionListHints names={names} />
      {(chosen?.holdable || holdMs !== undefined) && (
        <Row label="Held for (ms)">{(id) => <NumberField id={id} value={holdMs} onChange={onHold} min={LIMITS.minActionHoldMs} max={LIMITS.maxActionHoldMs} integer placeholder="A short press" />}</Row>
      )}
      <Row label="Confirm">{(id) => <SelectField id={id} value={confirm?.mode ?? "none"} options={CONFIRM_CHOICES} onChange={onConfirm} />}</Row>
      {confirm && (
        <Row label={confirm.mode === "hold" ? "Hold for (ms)" : "Within (ms)"}>
          {(id) => <NumberField id={id} value={confirm.ms} onChange={onConfirmMs} min={LIMITS.minConfirmMs} max={LIMITS.maxConfirmMs} integer placeholder={String(CONFIRM_DEFAULT_MS[confirm.mode])} />}
        </Row>
      )}
      {!confirm && names.some(isRiskyAction) && <Hint>This can't be undone in the game, and a single touch sends it.</Hint>}
    </>
  );
}
