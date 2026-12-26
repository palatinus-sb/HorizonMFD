import type { ReactNode } from "react";
import type { Condition, TextAlign, VerticalAlign } from "../../layout/types";
import type { ValueContext } from "../../layout/values";
import { ThemeColorPicker } from "../ColorField";
import { ConditionEditor } from "../ConditionEditor";
import { CheckField, Hint, PanelSection, Row, SelectField, type Option } from "../controls";

interface ColorRowProps {
  label: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  theme?: Record<string, string>;
  defaultLabel: string;
  defaultColor: string;
}

export function ColorRow({ label, value, onChange, theme, defaultLabel, defaultColor }: ColorRowProps) {
  return <Row label={label}>{() => <ThemeColorPicker value={value} onChange={onChange} theme={theme} defaultLabel={defaultLabel} defaultColor={defaultColor} />}</Row>;
}

const ALIGNMENTS: Option<TextAlign>[] = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
];

const VERTICAL_ALIGNMENTS: Option<VerticalAlign>[] = [
  { value: "top", label: "Top" },
  { value: "middle", label: "Middle" },
  { value: "bottom", label: "Bottom" },
];

export function VAlignRow({ value, fallback, onChange }: { value: VerticalAlign | undefined; fallback: VerticalAlign; onChange: (align: VerticalAlign | undefined) => void }) {
  const onAlign = (align: VerticalAlign) => onChange(align === fallback ? undefined : align);
  return <Row label="Vertical">{(id) => <SelectField id={id} value={value ?? fallback} options={VERTICAL_ALIGNMENTS} onChange={onAlign} />}</Row>;
}

/** The steady-processing option of buttons that blink while processing. */
export function SteadyField({ value, onChange, label = "Steady while processing (no blinking)" }: { value: boolean | undefined; onChange: (steady: true | undefined) => void; label?: string }) {
  return <CheckField checked={value ?? false} onChange={(on) => onChange(on || undefined)} label={label} />;
}

export function AlignRow({ value, fallback, onChange }: { value: TextAlign | undefined; fallback: TextAlign; onChange: (align: TextAlign | undefined) => void }) {
  const onAlign = (align: TextAlign) => onChange(align === fallback ? undefined : align);
  return <Row label="Align">{(id) => <SelectField id={id} value={value ?? fallback} options={ALIGNMENTS} onChange={onAlign} />}</Row>;
}

interface ConditionSectionProps {
  title: string;
  hint?: ReactNode;
  value: Condition | undefined;
  onChange: (condition: Condition | undefined) => void;
  ctx: ValueContext;
  emptyText: string;
}

/** A condition in its own section, e.g. when a lamp is lit. */
export function ConditionSection({ title, hint, value, onChange, ctx, emptyText }: ConditionSectionProps) {
  return (
    <PanelSection>
      <h3>{title}</h3>
      {hint && <Hint>{hint}</Hint>}
      <ConditionEditor value={value} onChange={onChange} ctx={ctx} emptyText={emptyText} />
    </PanelSection>
  );
}
