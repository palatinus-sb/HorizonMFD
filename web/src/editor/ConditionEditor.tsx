import styled from "@emotion/styled";
import { evaluate } from "../layout/conditions";
import type { Condition, ValueRef } from "../layout/types";
import type { ValueContext } from "../layout/values";
import {
  addItem,
  coerceValue,
  groupKind,
  inner,
  isGroup,
  isNegated,
  isRule,
  itemsOf,
  newRule,
  OP_LABELS,
  opsFor,
  removeItem,
  replaceItem,
  setGroupKind,
  setNegated,
  takesValue,
  withOp,
  type GroupKind,
  type Rule,
  type RuleOp,
} from "./conditions";
import { CheckField, Hint, Inline, NumberField, SelectField, TextField, type Option } from "./controls";
import { fieldAt, type FieldNode } from "./schema";
import { useSchema } from "./useServerData";
import { ValueRefField } from "./ValueRefField";

const Items = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

const Item = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px 0 6px 8px;
  border-left: 2px solid var(--ant-color-border);

  &[data-group="true"] {
    padding: 8px;
    border: 1px solid var(--ant-color-border);
    border-radius: var(--ant-border-radius);
  }
`;

const Now = styled.span`
  flex: none;
  min-width: 46px;
  color: var(--ant-color-text-tertiary);
  font-size: 11px;
  text-align: right;

  &[data-match="true"] {
    color: var(--ant-color-success);
  }
`;

const Grow = styled.div`
  flex: 1;
  min-width: 0;
`;

const OpBox = styled.div`
  flex: 0 0 120px;
`;

const KIND_OPTIONS: Option<GroupKind>[] = [
  { value: "all", label: "all of these" },
  { value: "any", label: "any of these" },
];

const BOOL_OPTIONS: Option<"true" | "false">[] = [
  { value: "true", label: "true" },
  { value: "false", label: "false" },
];

interface Props {
  value: Condition | undefined;
  /** Undefined when the last rule is removed. */
  onChange: (value: Condition | undefined) => void;
  ctx: ValueContext;
  /** Shown before the first rule is picked. */
  emptyText?: string;
  /** Nested groups are offered only at the top. */
  nested?: boolean;
}

/**
 * A condition over telemetry (docs/PLAN.md 2.5.3): rules joined by "all" or "any", each of which
 * may be negated, with one level of nested groups. A rule is only added once its field is picked,
 * so the layout never holds a rule without a field.
 */
export function ConditionEditor({ value, onChange, ctx, emptyText = "Choose a field to add a condition", nested = false }: Props) {
  const items = value ? itemsOf(value) : [];
  const grouped = value !== undefined && isGroup(value);

  const onKind = (kind: GroupKind) => value && onChange(setGroupKind(value, kind));
  const onItem = (index: number, next: Condition | undefined) => {
    if (!value) return;
    onChange(next === undefined ? removeItem(value, index) : replaceItem(value, index, next));
  };
  const onAdd = (item: Condition) => onChange(addItem(value, item));
  const onAddGroup = (item: Condition) => onChange(addItem(value, { any: [item] }));

  return (
    <Items>
      {grouped && items.length > 1 && (
        <Inline>
          <span>Match</span>
          <SelectField value={groupKind(value)} options={KIND_OPTIONS} onChange={onKind} />
        </Inline>
      )}
      {items.map((item, i) => (
        <ConditionItem key={i} index={i} item={item} onChange={onItem} ctx={ctx} />
      ))}
      <AddRule onAdd={onAdd} ctx={ctx} text={items.length === 0 ? emptyText : "Add a condition"} />
      {!nested && items.length > 0 && <AddRule onAdd={onAddGroup} ctx={ctx} text='Add an "any of" group' />}
    </Items>
  );
}

/** The field picker, turned into a new rule once a field is chosen. */
function AddRule({ onAdd, ctx, text }: { onAdd: (rule: Rule) => void; ctx: ValueContext; text: string }) {
  const { data: schema } = useSchema();
  const pick = (ref: ValueRef | undefined, node?: FieldNode) => {
    if (!ref) return;
    const info = schema ? fieldAt(schema, ref.section, ref.path) : undefined;
    onAdd(newRule(ref, node?.kind ?? info?.kind, node?.enumValues ?? info?.enumValues));
  };
  return <ValueRefField value={undefined} onChange={pick} sections={ctx.sections} emptyText={text} />;
}

interface ItemProps {
  index: number;
  item: Condition;
  onChange: (index: number, next: Condition | undefined) => void;
  ctx: ValueContext;
}

function ConditionItem({ index, item, onChange, ctx }: ItemProps) {
  const negated = isNegated(item);
  const body = inner(item);
  const rewrap = (next: Condition | undefined) => onChange(index, next && (negated ? { not: next } : next));
  const onNot = (not: boolean) => onChange(index, setNegated(item, not));
  const matches = evaluate(item, ctx);

  return (
    <Item data-group={isGroup(body) || undefined}>
      {isRule(body) ? (
        <RuleRow rule={body} onChange={rewrap} ctx={ctx} />
      ) : (
        <ConditionEditor value={isGroup(body) ? body : undefined} onChange={rewrap} ctx={ctx} nested />
      )}
      <Inline>
        <CheckField checked={negated} onChange={onNot} label="not" />
        <Grow />
        <Now data-match={matches} title="What this gives with the live values">
          {matches ? "✓ now" : "✗ now"}
        </Now>
      </Inline>
    </Item>
  );
}

function RuleRow({ rule, onChange, ctx }: { rule: Rule; onChange: (next: Condition | undefined) => void; ctx: ValueContext }) {
  const { data: schema } = useSchema();
  const info = schema ? fieldAt(schema, rule.ref.section, rule.ref.path) : undefined;
  const kind = info?.kind;
  const enumValues = info?.enumValues;

  const onField = (ref: ValueRef | undefined, node?: FieldNode) => {
    if (!ref) {
      onChange(undefined);
      return;
    }
    const nextKind = node?.kind;
    // Keep the operator (and value) when it still fits the new field.
    if (opsFor(nextKind).includes(rule.op)) onChange({ ...rule, ref: { ...rule.ref, section: ref.section, path: ref.path } });
    else onChange(newRule(ref, nextKind, node?.enumValues));
  };

  const opList = opsFor(kind);
  if (!opList.includes(rule.op)) opList.push(rule.op);
  const ops: Option<RuleOp>[] = opList.map((op) => ({ value: op, label: OP_LABELS[op] }));
  const onOp = (op: RuleOp) => onChange(withOp(rule, op, kind, enumValues));

  const value = "value" in rule ? rule.value : undefined;
  const setValue = (v: string | number | boolean) => onChange({ ref: rule.ref, op: rule.op, value: v } as Rule);
  const onText = (text: string | undefined) => setValue(coerceValue(text ?? "", kind));
  const onNumber = (n: number | undefined) => setValue(n ?? 0);
  const onBool = (b: "true" | "false") => setValue(b === "true");
  const onEnum = (v: string) => setValue(v);
  const values = enumValues ?? [];
  const enumList = value !== undefined && !values.includes(String(value)) ? [String(value), ...values] : values;
  const enumOptions: Option<string>[] = enumList.map((v) => ({ value: v, label: v }));

  let valueField = null;
  if (takesValue(rule.op)) {
    if (kind === "enum" && enumOptions.length > 0) valueField = <SelectField value={String(value ?? "")} options={enumOptions} onChange={onEnum} />;
    else if (kind === "boolean") valueField = <SelectField value={String(value === true || value === "true") as "true" | "false"} options={BOOL_OPTIONS} onChange={onBool} />;
    else if (kind === "number" && typeof value !== "string") valueField = <NumberField value={typeof value === "number" ? value : undefined} onChange={onNumber} />;
    else valueField = <TextField value={value === undefined ? undefined : String(value)} onChange={onText} placeholder="value" />;
  }

  return (
    <>
      <ValueRefField value={rule.ref} onChange={onField} sections={ctx.sections} />
      <Inline>
        <OpBox>
          <SelectField value={rule.op} options={ops} onChange={onOp} />
        </OpBox>
        {valueField && <Grow>{valueField}</Grow>}
      </Inline>
      {rule.op === "stale" && <Hint>Staleness isn't applied for now, so this never matches.</Hint>}
    </>
  );
}
