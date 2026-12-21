import styled from "@emotion/styled";
import { useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from "react";
import { namedValueProblem, newValueName } from "../layout/template";
import type { DataBinding, NamedValue, ValueRef } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { Hint, Inline, Input, PanelButton, PanelSection, SectionHead } from "./controls";
import { FormatFields } from "./fields";
import { removeAt, replaceAt } from "./listOps";
import { withPatch } from "./ops";
import { fieldAt, type FieldNode } from "./schema";
import { useSchema } from "./useServerData";
import { ValueRefField } from "./ValueRefField";

// Named values (layout/template.ts): a field and its format, shown as `{name}` in texts. Widgets
// have their own (Data tab), and the layout has some for every widget (General tab).

const Item = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border: 1px solid var(--ant-color-border-secondary);
  border-radius: var(--ant-border-radius);

  & + & {
    margin-top: 2px;
  }
`;

const NameLine = styled(Inline)`
  & > :first-child {
    flex: 1;
    min-width: 0;
  }
`;

/** A name the editor gave, which picking a field replaces with the field's own name. */
const AUTO_NAME = /^v\d+$/;

/** The edits a values list makes; a rename also rewrites the `{old}` placeholders that show it. */
export interface NamedValuesEdits {
  onChange: (values: NamedValue[] | undefined, field: string) => void;
  /** Renames `from` to `to` (and its placeholders), then sets `values` when given: one undo step. */
  onRename: (from: string, to: string, values?: NamedValue[]) => void;
}

interface Props extends NamedValuesEdits {
  title?: string;
  hint: ReactNode;
  values: NamedValue[] | undefined;
  ctx: ValueContext;
}

/** A list of named values, each a field with its format, and Add a value. */
export function NamedValuesSection({ title = "Values for the texts", hint, values = [], ctx, onChange, onRename }: Props) {
  const names = values.map((v) => v.name);
  const set = (next: NamedValue[], field: string) => onChange(next.length > 0 ? next : undefined, field);
  const add = () => set([...values, { name: newValueName(names), section: "", path: "" }], "namedValues.add");
  return (
    <PanelSection>
      <SectionHead>
        <h3>{title}</h3>
      </SectionHead>
      <Hint>{hint}</Hint>
      {values.map((value, i) => (
        <ValueItem
          key={`${i}:${value.name}`}
          value={value}
          taken={names.filter((_, j) => j !== i)}
          ctx={ctx}
          onChange={(next, field) => set(replaceAt(values, i, next), `namedValues.${i}.${field}`)}
          onRename={(to, next) => onRename(value.name, to, next ? replaceAt(values, i, { ...next, name: to }) : undefined)}
          onRemove={() => set(removeAt(values, i), "namedValues.remove")}
        />
      ))}
      <Inline>
        <PanelButton type="button" onClick={add}>
          Add a value
        </PanelButton>
      </Inline>
    </PanelSection>
  );
}

interface ItemProps {
  value: NamedValue;
  /** The other values' names. */
  taken: string[];
  ctx: ValueContext;
  onChange: (value: NamedValue, field: string) => void;
  /** Renames it; `value` also changes it in the same step. */
  onRename: (to: string, value?: NamedValue) => void;
  onRemove: () => void;
}

function ValueItem({ value, taken, ctx, onChange, onRename, onRemove }: ItemProps) {
  const { data: schema } = useSchema();
  const [draft, setDraft] = useState(value.name);
  const problem = draft === value.name ? null : namedValueProblem(draft, taken);
  const kind = value.path && schema ? fieldAt(schema, value.section, value.path) : undefined;

  const onName = (e: ChangeEvent<HTMLInputElement>) => setDraft(e.target.value.trim());
  const commit = () => {
    if (draft !== value.name && namedValueProblem(draft, taken) === null) onRename(draft);
    else setDraft(value.name);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") commit();
    if (e.key === "Escape") setDraft(value.name);
  };
  const onRef = (ref: ValueRef | undefined, node?: FieldNode) => {
    // Keep the format when only the field changes.
    const next: NamedValue = ref ? { ...value, section: ref.section, path: ref.path } : { ...value, section: "", path: "" };
    const fieldName = node?.path.split(".").filter((s) => !/^\d+$/.test(s)).pop();
    if (ref && AUTO_NAME.test(value.name) && fieldName) {
      const name = newValueName(taken, fieldName);
      if (name !== value.name) return onRename(name, next);
    }
    onChange(next, "field");
  };
  const onFormat = (patch: Partial<DataBinding>, field: string) => onChange(withPatch<NamedValue>(value, patch), field);

  return (
    <Item>
      <NameLine>
        <Input
          value={draft}
          onChange={onName}
          onBlur={commit}
          onKeyDown={onKey}
          prefix="{"
          suffix="}"
          maxLength={32}
          spellCheck={false}
          aria-label="Value name"
          aria-invalid={problem ? true : undefined}
          status={problem ? "error" : undefined}
        />
        <PanelButton type="button" onClick={onRemove} aria-label={`Remove the value ${value.name}`} title="Remove (texts that show it keep the placeholder)">
          ×
        </PanelButton>
      </NameLine>
      {problem && <Hint>{problem}</Hint>}
      <ValueRefField value={value.path ? value : undefined} onChange={onRef} sections={ctx.sections} emptyText="Choose its field" />
      {value.path && <FormatFields binding={value} enumValues={kind?.enumValues} onPatch={onFormat} />}
    </Item>
  );
}
