import styled from "@emotion/styled";
import type { InputRef } from "antd";
import { useRef, useState, type ChangeEvent } from "react";
import { insertAt, placeholderFor, renderTemplate } from "../../layout/template";
import type { DataBinding } from "../../layout/types";
import type { ValueContext } from "../../layout/values";
import { FieldPicker } from "../FieldPicker";
import { Hint, Inline, Input, PanelButton, Row } from "../controls";
import { useEditor } from "../store";
import type { FieldNode } from "../schema";
import { useSchema } from "../useServerData";

const Preview = styled.output`
  padding: 4px 8px;
  border-radius: var(--ant-border-radius);
  background: var(--ant-color-bg-layout);
  color: var(--ant-color-success);
  font-family: ui-monospace, monospace;
  font-size: 12px;
  white-space: pre-wrap;
`;

const NamedButtons = styled(Inline)`
  flex-wrap: wrap;
`;

/** The hint under a template field. */
export function TemplateHint({ value }: { value?: boolean }) {
  return (
    <Hint>
      <code>{"{vehicle.some.field:1}"}</code> shows a field with 1 decimal{value ? <>, <code>{"{value}"}</code> the widget's value</> : null}, <code>{"{name}"}</code> a named value with
      its own unit and format (Data tab, or the layout's). Use <code>{"{ }"}</code> next to a field to pick one.
    </Hint>
  );
}

interface TemplateProps {
  label: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  placeholder?: string;
  ctx: ValueContext;
  binding?: DataBinding;
  maxLength?: number;
}

const InputLine = styled(Inline)`
  flex-wrap: nowrap;

  & > :first-child {
    flex: 1;
    min-width: 0;
  }
`;

const PickerHead = styled(Inline)`
  justify-content: space-between;
  color: var(--ant-color-text-secondary);
  font-size: 12px;
`;

/**
 * A text field that takes placeholders, with what it shows now under it. `{ }` opens the field
 * picker and inserts the chosen field's placeholder at the caret.
 */
export function TemplateRow({ label, value, onChange, placeholder, ctx, binding, maxLength = 200 }: TemplateProps) {
  const { data: schema, error } = useSchema();
  const input = useRef<InputRef>(null);
  const [picking, setPicking] = useState(false);
  const [tooLong, setTooLong] = useState(false);
  const preview = value ? renderTemplate(value, ctx, binding) : "";

  const change = (e: ChangeEvent<HTMLInputElement>) => {
    setTooLong(false);
    onChange(e.target.value === "" ? undefined : e.target.value);
  };
  const toggle = () => {
    setTooLong(false);
    setPicking((p) => !p);
  };
  const insert = (placeholder: string) => {
    const text = value ?? "";
    const element = input.current?.input;
    // Never focused: at the end.
    const start = element?.selectionStart ?? text.length;
    const end = element?.selectionEnd ?? start;
    const next = insertAt(text, placeholder, start, end);
    if (next.text.length > maxLength) {
      setTooLong(true);
      return;
    }
    onChange(next.text);
    setPicking(false);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.input?.setSelectionRange(next.caret, next.caret);
    });
  };
  const pick = (node: FieldNode) => insert(placeholderFor(node));
  const insertValue = () => insert("{value}");
  // The named values its texts can show: the widget's own and the layout's (marked), as in ctx.
  const named = ctx.values ?? [];
  const layoutValues = useEditor((s) => s.layout?.namedValues);

  return (
    <>
      <Row label={label}>
        {(id) => (
          <InputLine>
            <Input ref={input} id={id} value={value ?? ""} onChange={change} placeholder={placeholder} maxLength={maxLength} />
            <PanelButton type="button" onClick={toggle} aria-expanded={picking} aria-label={`Insert a field into ${label}`} title="Insert a field">
              {"{ }"}
            </PanelButton>
          </InputLine>
        )}
      </Row>
      {picking && (
        <>
          <PickerHead>
            <span>Insert a field at the cursor</span>
            {binding && (
              <PanelButton type="button" onClick={insertValue} title="Insert {value}">
                Widget's value
              </PanelButton>
            )}
          </PickerHead>
          {named.length > 0 && (
            <NamedButtons aria-label="Named values">
              {named.map((v) => (
                <PanelButton key={v.name} type="button" onClick={() => insert(`{${v.name}}`)} title={`Insert {${v.name}}: ${v.path ? `${v.section}.${v.path}` : "no field yet"}`}>
                  {`{${v.name}}`}
                  {layoutValues?.includes(v) ? " (layout)" : ""}
                </PanelButton>
              ))}
            </NamedButtons>
          )}
          {tooLong && <Hint>That would make the text longer than {maxLength} characters.</Hint>}
          {schema ? <FieldPicker schema={schema} sections={ctx.sections} onPick={pick} /> : <Hint>{error ? `Can't load the fields (${error}).` : "Loading the fields…"}</Hint>}
        </>
      )}
      {value && preview !== value && <Preview aria-label={`${label} preview`}>{preview}</Preview>}
    </>
  );
}
