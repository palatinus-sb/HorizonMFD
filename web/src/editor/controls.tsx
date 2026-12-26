import styled from "@emotion/styled";
import { CONTROL_BORDER } from "../ui/theme";
import { Alert, Button, Checkbox, Input as AntInput, Select, Typography, type InputProps, type InputRef } from "antd";
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ChangeEvent, type MouseEventHandler, type ReactNode, type Ref } from "react";

// The editor's side-panel controls: antd components, compact, with the value conventions the panels rely on
// (empty text is undefined, numbers only pass on once they are valid). The panels build only on these.

const headingStyles = `
  margin: 0;
  color: var(--ant-color-text-secondary);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
`;

export const PanelSection = styled.section`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-bottom: 1px solid var(--ant-color-split);

  & > h3 {
    ${headingStyles}
  }
`;

/** A section's heading with a button at the end of the line (e.g. Reset). */
export const SectionHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 24px;

  & > h3 {
    ${headingStyles}
  }
`;

const RowBox = styled.div`
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  font-size: 14px;

  /* At the top, level with the first line of a tall control (an open color picker). */
  & > label {
    padding-top: 5px;
    color: var(--ant-color-text-secondary);
  }
`;

/**
 * For the few controls that aren't antd inputs (the key recorder): looks like an antd input.
 */
export const inputStyles = `
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 0 11px;
  min-height: 32px;
  border: ${CONTROL_BORDER}px solid var(--ant-color-border);
  border-radius: var(--ant-border-radius-sm);
  background: var(--ant-color-bg-container);
  color: var(--ant-color-text);
  font: inherit;
  font-size: 14px;
  transition: border-color 0.2s;

  &:hover {
    border-color: var(--ant-color-primary-hover);
  }
  &:focus,
  &:focus-within {
    outline: none;
    border-color: var(--ant-color-primary);
    box-shadow: 0 0 0 2px var(--ant-color-primary-bg);
  }
  &[aria-invalid="true"] {
    border-color: var(--ant-color-error);
  }
  &:disabled {
    opacity: 0.5;
  }
`;

/** An antd text input for the panels. `ref` reaches the antd input (caret, focus). */
export function Input(props: InputProps & { ref?: Ref<InputRef> }) {
  return <AntInput {...props} />;
}

type PanelButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "color"> & {
  type?: "button" | "submit";
  /** Shown as a selected (primary) button while true. */
  "aria-pressed"?: boolean;
  /** Selected shows filled instead of outlined, for toggles that must stand out (a key's modifiers). */
  filled?: boolean;
  [data: `data-${string}`]: string | undefined;
};

/** An antd button for the panels. `aria-pressed` makes it a toggle that shows as selected. */
export function PanelButton({ type = "button", "aria-pressed": pressed, filled = false, onClick, children, ...rest }: PanelButtonProps) {
  return (
    <Button
      {...rest}
      htmlType={type}
      type={pressed ? "primary" : "default"}
      ghost={pressed && !filled}
      aria-pressed={pressed}
      onClick={onClick as MouseEventHandler<HTMLElement> | undefined}
    >
      {children}
    </Button>
  );
}

export const Hint = styled(Typography.Paragraph)`
  && {
    margin: 0;
    color: var(--ant-color-text-tertiary);
    font-size: 12px;
    line-height: 1.4;
  }
`;

/** A list of what is wrong, as a warning. Children are <li>s. */
export function Problems({ children, "aria-label": label }: { children: ReactNode; "aria-label"?: string }) {
  return (
    <Alert
      type="warning"
      aria-label={label}
      style={{ padding: "6px 8px", fontSize: 12 }}
      title={<ul style={{ margin: 0, paddingLeft: 16, lineHeight: 1.45 }}>{children}</ul>}
    />
  );
}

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
  const change = (e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value === "" ? undefined : e.target.value);
  return (
    <Input
      id={id}
      value={value ?? ""}
      onChange={change}
      placeholder={placeholder}
      maxLength={maxLength}
      status={invalid ? "error" : undefined}
      aria-invalid={invalid || undefined}
    />
  );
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

/**
 * A number box that keeps what is typed ("1.", "-") until it is a number in range. Emptied, it stays
 * empty while it has the focus, also when its owner puts a default in its place: that shows on leaving.
 */
export function NumberField({ id, value, onChange, min, max, step, integer, placeholder }: NumberFieldProps) {
  const shown = value === undefined ? "" : String(value);
  const [text, setText] = useState(shown);
  const emptied = useRef(false);
  useEffect(() => {
    setText((current) => (emptied.current || (Number(current) === value && current !== "") ? current : shown));
  }, [value, shown]);
  const blur = () => {
    if (emptied.current) setText(shown);
    emptied.current = false;
  };
  const valid = (n: number) => Number.isFinite(n) && (!integer || Number.isInteger(n)) && (min === undefined || n >= min) && (max === undefined || n <= max);
  const change = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setText(raw);
    emptied.current = raw.trim() === "";
    if (emptied.current) onChange(undefined);
    else if (valid(Number(raw))) onChange(Number(raw));
  };
  const invalid = text.trim() !== "" && !valid(Number(text));
  return (
    <Input
      id={id}
      type="number"
      inputMode="decimal"
      value={text}
      onChange={change}
      onBlur={blur}
      min={min}
      max={max}
      step={step ?? (integer ? 1 : "any")}
      placeholder={placeholder}
      status={invalid ? "error" : undefined}
      aria-invalid={invalid || undefined}
    />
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
  return (
    <Select<T>
      id={id}
      value={value}
      options={options as Option<T>[]}
      onChange={onChange}
      popupMatchSelectWidth={false}
      style={{ width: "100%", minWidth: 0 }}
    />
  );
}

export function CheckField({ checked, onChange, label, disabled }: { checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <Checkbox checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} style={{ fontSize: 13 }}>
      {label}
    </Checkbox>
  );
}
