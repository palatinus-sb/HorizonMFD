import styled from "@emotion/styled";
import { useCallback, useEffect, useId, useState, type ChangeEvent, type ReactNode } from "react";

// Form controls for the editor's side panels.

export const PanelSection = styled.section`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-bottom: 1px solid #1c2128;

  & > h3 {
    margin: 0;
    color: #9aa5b1;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
`;

const RowBox = styled.div`
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  font-size: 13px;

  /* At the top, level with the first line of a tall control (an open color picker). */
  & > label {
    padding-top: 5px;
    color: #9aa5b1;
  }
`;

export const inputStyles = `
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 4px 7px;
  border: 1px solid #3a434f;
  border-radius: 5px;
  background: #0f1216;
  color: #e6edf3;
  font: inherit;
  font-size: 13px;

  &:focus {
    outline: none;
    border-color: #58a6ff;
  }
  &[aria-invalid="true"] {
    border-color: #f85149;
  }
  &:disabled {
    opacity: 0.5;
  }
`;

export const Input = styled.input`
  ${inputStyles}
`;

const SelectBox = styled.select`
  ${inputStyles}
`;

export const SmallButton = styled.button`
  padding: 3px 9px;
  border: 1px solid #3a434f;
  border-radius: 5px;
  background: #21262d;
  color: #e6edf3;
  font: inherit;
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: #6e7681;
  }
  &[aria-pressed="true"] {
    border-color: #58a6ff;
    color: #58a6ff;
  }
  &:disabled {
    opacity: 0.45;
    cursor: default;
  }
`;

export const Hint = styled.p`
  margin: 0;
  color: #7d8590;
  font-size: 12px;
  line-height: 1.4;

  & code {
    color: #c9d1d9;
  }
`;

export const Problems = styled.ul`
  margin: 0;
  padding: 6px 8px 6px 22px;
  border: 1px solid #6b5419;
  border-radius: 6px;
  background: #2b2310;
  color: #e3b341;
  font-size: 12px;
  line-height: 1.45;
`;

export const Inline = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
`;

/** A labelled row. `children` gets the id for its control. */
export function Row({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <RowBox>
      <label htmlFor={id}>{label}</label>
      {children(id)}
    </RowBox>
  );
}

interface TextFieldProps {
  id?: string;
  value: string | undefined;
  /** Empty text is passed as undefined, so the field is left out of the layout. */
  onChange: (value: string | undefined) => void;
  placeholder?: string;
  maxLength?: number;
  invalid?: boolean;
}

export function TextField({ id, value, onChange, placeholder, maxLength = 200, invalid }: TextFieldProps) {
  const change = useCallback((e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value === "" ? undefined : e.target.value), [onChange]);
  return <Input id={id} type="text" value={value ?? ""} onChange={change} placeholder={placeholder} maxLength={maxLength} aria-invalid={invalid || undefined} />;
}

interface NumberFieldProps {
  id?: string;
  value: number | undefined;
  /** Undefined when emptied. Out-of-range or partly typed numbers aren't passed on. */
  onChange: (value: number | undefined) => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  placeholder?: string;
}

/** A number box that keeps what is typed ("1.", "-") until it is a number in range. */
export function NumberField({ id, value, onChange, min, max, step, integer, placeholder }: NumberFieldProps) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  useEffect(() => {
    setText((current) => (Number(current) === value && current !== "" ? current : value === undefined ? "" : String(value)));
  }, [value]);
  const valid = useCallback(
    (n: number) => Number.isFinite(n) && (!integer || Number.isInteger(n)) && (min === undefined || n >= min) && (max === undefined || n <= max),
    [min, max, integer],
  );
  const change = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value;
      setText(raw);
      if (raw.trim() === "") onChange(undefined);
      else if (valid(Number(raw))) onChange(Number(raw));
    },
    [onChange, valid],
  );
  const invalid = text.trim() !== "" && !valid(Number(text));
  return (
    <Input id={id} type="number" inputMode="decimal" value={text} onChange={change} min={min} max={max} step={step ?? (integer ? 1 : "any")} placeholder={placeholder} aria-invalid={invalid || undefined} />
  );
}

export interface Option<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

interface SelectFieldProps<T extends string> {
  id?: string;
  value: T;
  options: ReadonlyArray<Option<T>>;
  onChange: (value: T) => void;
}

export function SelectField<T extends string>({ id, value, options, onChange }: SelectFieldProps<T>) {
  const change = useCallback((e: ChangeEvent<HTMLSelectElement>) => onChange(e.target.value as T), [onChange]);
  return (
    <SelectBox id={id} value={value} onChange={change}>
      {options.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </SelectBox>
  );
}

const CheckLabel = styled.label`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  cursor: pointer;
`;

export function CheckField({ checked, onChange, label, disabled }: { checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean }) {
  const change = useCallback((e: ChangeEvent<HTMLInputElement>) => onChange(e.target.checked), [onChange]);
  return (
    <CheckLabel>
      <input type="checkbox" checked={checked} onChange={change} disabled={disabled} />
      {label}
    </CheckLabel>
  );
}
