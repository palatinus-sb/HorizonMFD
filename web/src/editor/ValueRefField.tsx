import styled from "@emotion/styled";
import { useState } from "react";
import type { ValueRef } from "../layout/types";
import type { SectionState } from "../types";
import { Hint, Inline, PanelButton } from "./controls";
import { FieldPicker } from "./FieldPicker";
import { fieldAt, isBindable, type FieldNode, type ValueKind } from "./schema";
import { useSchema } from "./useServerData";

const Current = styled.code`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--ant-color-text);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;

  &[data-unknown="true"] {
    color: var(--ant-color-warning-text);
  }
  &[data-empty="true"] {
    color: var(--ant-color-text-tertiary);
    font-family: inherit;
  }
`;

interface Props {
  value: ValueRef | undefined;
  onChange: (value: ValueRef | undefined, node?: FieldNode) => void;
  sections: Record<string, SectionState | null | undefined>;
  accept?: (kind: ValueKind) => boolean;
  emptyText?: string;
}

/** A telemetry value: the chosen field, and *Choose…* to open the field picker. */
export function ValueRefField({ value, onChange, sections, accept = isBindable, emptyText = "No field" }: Props) {
  const { data: schema, error } = useSchema();
  const [picking, setPicking] = useState(false);
  const toggle = () => setPicking((p) => !p);
  const clear = () => onChange(undefined);
  const pick = (node: FieldNode) => {
    onChange({ section: node.section, path: node.path }, node);
    setPicking(false);
  };

  const unknown = value && schema ? fieldAt(schema, value.section, value.path) === undefined : false;

  return (
    <>
      <Inline>
        <Current data-unknown={unknown || undefined} data-empty={!value || undefined} title={value ? `${value.section}.${value.path}` : undefined}>
          {value ? `${value.section}.${value.path}` : emptyText}
        </Current>
        <PanelButton type="button" onClick={toggle} aria-expanded={picking}>
          {picking ? "Close" : value ? "Change…" : "Choose…"}
        </PanelButton>
        {value && (
          <PanelButton type="button" onClick={clear} aria-label="Remove the field">
            ×
          </PanelButton>
        )}
      </Inline>
      {unknown && <Hint>This game build has no such field; it will show as missing.</Hint>}
      {picking &&
        (schema ? (
          <FieldPicker schema={schema} sections={sections} value={value} onPick={pick} accept={accept} />
        ) : (
          <Hint>{error ? `Can't load the fields (${error}).` : "Loading the fields…"}</Hint>
        ))}
    </>
  );
}
