import styled from "@emotion/styled";
import type { InputRef } from "antd";
import { useRef, useState, type ChangeEvent, type MouseEvent, type ReactNode } from "react";
import { insertAt, placeholderFor, renderTemplate } from "../layout/template";
import type { Animation, Condition, DataBinding, Legend, MemoLine, TextAlign, ToggleState, ValueFormat, ValueRef, Zone } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { ColorField, ThemeColorPicker } from "./ColorField";
import { ConditionEditor } from "./ConditionEditor";
import { FieldPicker } from "./FieldPicker";
import { CheckField, Hint, Inline, Input, NumberField, PanelButton, PanelSection, Row, SelectField, TextField, type Option } from "./controls";
import { moveBy, removeAt, replaceAt } from "./listOps";
import { withPatch } from "./ops";
import { fieldAt, type FieldNode, type ValueKind } from "./schema";
import { useSchema } from "./useServerData";
import { ValueRefField } from "./ValueRefField";

// The building blocks of the widget kinds' editors (web/src/widgets/*): each kind puts together
// the ones it needs.

const Preview = styled.output`
  padding: 4px 8px;
  border-radius: var(--ant-border-radius);
  background: var(--ant-color-bg-layout);
  color: var(--ant-color-success);
  font-family: ui-monospace, monospace;
  font-size: 12px;
  white-space: pre-wrap;
`;

const ZoneRow = styled.div`
  display: grid;
  grid-template-columns: 64px 64px minmax(0, 1fr) auto;
  gap: 4px;
  align-items: start;
`;

const SectionHead = styled(Inline)`
  justify-content: space-between;
`;

/** The hint under a template field. */
export function TemplateHint({ value }: { value?: boolean }) {
  return (
    <Hint>
      <code>{"{vehicle.some.field:1}"}</code> shows a field with 1 decimal{value ? <>, <code>{"{value}"}</code> the widget's value</> : null}. Use <code>{"{ }"}</code> next to a field to pick one.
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
          {tooLong && <Hint>That would make the text longer than {maxLength} characters.</Hint>}
          {schema ? <FieldPicker schema={schema} sections={ctx.sections} onPick={pick} /> : <Hint>{error ? `Can't load the fields (${error}).` : "Loading the fields…"}</Hint>}
        </>
      )}
      {value && preview !== value && <Preview aria-label={`${label} preview`}>{preview}</Preview>}
    </>
  );
}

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

const isNumber = (kind: ValueKind) => kind === "number";

interface ValueSectionProps {
  title?: string;
  value: DataBinding | undefined;
  onChange: (value: DataBinding | undefined, field: string) => void;
  ctx: ValueContext;
  theme?: Record<string, string>;
  /** Bars and gauges: a range and color zones, and only number fields. */
  ranged?: boolean;
  emptyText?: string;
}

/** The value a widget shows: the field, how it's written and, for bars and gauges, its range and zones. */
export function ValueSection({ title = "Value", value, onChange, ctx, theme, ranged, emptyText = "Not bound to a field" }: ValueSectionProps) {
  const { data: schema } = useSchema();
  const kind = value && schema ? fieldAt(schema, value.section, value.path) : undefined;
  const onRef = (ref: ValueRef | undefined) => {
    if (!ref) return onChange(undefined, "value");
    // Keep the format, range and zones when only the field changes.
    const next: DataBinding = { ...value, ...ref };
    onChange(ranged && !next.range ? { ...next, range: { min: 0, max: 100 } } : next, "value");
  };
  const patch = (p: Partial<DataBinding>, field: string) => value && onChange(withPatch(value, p), `value.${field}`);
  return (
    <>
      <PanelSection>
        <h3>{title}</h3>
        <ValueRefField value={value} onChange={onRef} sections={ctx.sections} accept={ranged ? isNumber : undefined} emptyText={emptyText} />
        {value && <FormatFields binding={value} enumValues={kind?.enumValues} onPatch={patch} />}
      </PanelSection>
      {value && ranged && (
        <PanelSection>
          <h3>Range and zones</h3>
          {kind && kind.kind !== "number" && <Hint>This field isn't a number.</Hint>}
          <RangeFields binding={value} ctx={ctx} theme={theme} onPatch={patch} />
        </PanelSection>
      )}
    </>
  );
}

interface FormatProps {
  binding: DataBinding;
  enumValues?: string[];
  onPatch: (patch: Partial<DataBinding>, field: string) => void;
}

function FormatFields({ binding, enumValues, onPatch }: FormatProps) {
  const format = binding.format ?? {};
  const set = (patch: Partial<ValueFormat>, field: string) => {
    const next = withPatch(format, patch);
    onPatch({ format: Object.keys(next).length > 0 ? next : undefined }, `format.${field}`);
  };
  const onDecimals = (decimals: number | undefined) => set({ decimals }, "decimals");
  const onUnit = (unit: string | undefined) => set({ unit }, "unit");
  const onScale = (scale: number | undefined) => set({ scale }, "scale");
  const onEnumLabel = (e: ChangeEvent<HTMLInputElement>) => {
    const value = e.currentTarget.dataset.value!;
    const labels = withPatch(format.enumLabels ?? {}, { [value]: e.target.value === "" ? undefined : e.target.value });
    set({ enumLabels: Object.keys(labels).length > 0 ? labels : undefined }, `enum.${value}`);
  };

  return (
    <>
      <Row label="Decimals">{(id) => <NumberField id={id} value={format.decimals} onChange={onDecimals} min={0} max={6} integer placeholder="as is" />}</Row>
      <Row label="Unit">{(id) => <TextField id={id} value={format.unit} onChange={onUnit} placeholder="e.g. m/s" maxLength={12} />}</Row>
      <Row label="Scale">{(id) => <NumberField id={id} value={format.scale} onChange={onScale} placeholder="1 (e.g. 100 for 0–1 → %)" />}</Row>
      {enumValues && enumValues.length > 0 && (
        <>
          <Hint>Labels for the choices (empty: the name as the game sends it).</Hint>
          {enumValues.map((v) => (
            <Row key={v} label={v.replace(/^[A-Z0-9]+(?:_[A-Z0-9]+)*?_(?=[A-Z0-9]+$)/, "")}>
              {(id) => <Input id={id} type="text" data-value={v} value={format.enumLabels?.[v] ?? ""} onChange={onEnumLabel} placeholder={v} title={v} />}
            </Row>
          ))}
        </>
      )}
    </>
  );
}

interface RangeProps {
  binding: DataBinding;
  ctx: ValueContext;
  theme?: Record<string, string>;
  onPatch: (patch: Partial<DataBinding>, field: string) => void;
}

function RangeFields({ binding, ctx, theme, onPatch }: RangeProps) {
  const range = binding.range ?? { min: 0, max: 100 };
  const maxFromField = typeof range.max === "object";
  const onMin = (min: number | undefined) => onPatch({ range: { ...range, min: min ?? 0 } }, "range.min");
  const onMax = (max: number | undefined) => onPatch({ range: { ...range, max: max ?? 100 } }, "range.max");
  const onMaxRef = (max: ValueRef | undefined) => onPatch({ range: { ...range, max: max ?? 100 } }, "range.maxRef");
  const onMaxMode = (fromField: boolean) => onPatch({ range: { ...range, max: fromField ? { section: binding.section, path: "" } : 100 } }, "range.mode");

  const zones = binding.zones ?? [];
  const setZones = (next: Zone[], field: string) => onPatch({ zones: next.length > 0 ? next : undefined }, field);
  const addZone = () => setZones([...zones, { from: range.min, to: range.min, color: "#f85149" }], "zones.add");

  return (
    <>
      <Row label="Min">{(id) => <NumberField id={id} value={range.min} onChange={onMin} />}</Row>
      <CheckField checked={maxFromField} onChange={onMaxMode} label="Max comes from a field (e.g. the tank's capacity)" />
      {maxFromField ? (
        <ValueRefField value={(range.max as ValueRef).path ? (range.max as ValueRef) : undefined} onChange={onMaxRef} sections={ctx.sections} accept={isNumber} emptyText="Choose the max field" />
      ) : (
        <Row label="Max">{(id) => <NumberField id={id} value={range.max as number} onChange={onMax} />}</Row>
      )}
      <Hint>Zones color the widget while the value is in them (raw units, like the range).</Hint>
      {zones.map((zone, i) => (
        <ZoneEditor key={i} index={i} zone={zone} zones={zones} theme={theme} onChange={setZones} />
      ))}
      <Inline>
        <PanelButton type="button" onClick={addZone}>
          Add a zone
        </PanelButton>
      </Inline>
    </>
  );
}

function ZoneEditor({ index, zone, zones, theme, onChange }: { index: number; zone: Zone; zones: Zone[]; theme?: Record<string, string>; onChange: (zones: Zone[], field: string) => void }) {
  const set = (patch: Partial<Zone>, field: string) => onChange(replaceAt(zones, index, { ...zone, ...patch }), `zones.${index}.${field}`);
  const onFrom = (from: number | undefined) => set({ from: from ?? 0 }, "from");
  const onTo = (to: number | undefined) => set({ to: to ?? 0 }, "to");
  const onColor = (color: string | undefined) => set({ color: color ?? "#f85149" }, "color");
  const remove = (e: MouseEvent) => {
    e.preventDefault();
    onChange(removeAt(zones, index), "zones.remove");
  };
  return (
    <ZoneRow>
      <NumberField value={zone.from} onChange={onFrom} placeholder="from" />
      <NumberField value={zone.to} onChange={onTo} placeholder="to" />
      <ColorField value={zone.color} onChange={onColor} theme={theme} clearable={false} />
      <PanelButton type="button" onClick={remove} aria-label={`Remove zone ${index + 1}`}>
        ×
      </PanelButton>
    </ZoneRow>
  );
}

/** The "Smooth changes" checkbox: on by default, so only `false` is stored. */
export function SmoothField({ value, onChange, label }: { value: boolean | undefined; onChange: (smooth: false | undefined) => void; label: string }) {
  const onCheck = (on: boolean) => onChange(on ? undefined : false);
  return <CheckField checked={value !== false} onChange={onCheck} label={label} />;
}

// ---------- Split-legend legends ----------

interface LegendProps {
  title: string;
  legend: Legend;
  defaultLabel: string;
  defaultColor: string;
  ctx: ValueContext;
  theme?: Record<string, string>;
  onChange: (legend: Legend, field: string) => void;
}

const SubHead = styled.h4`
  margin: 6px 0 0;
  color: var(--ant-color-text-secondary);
  font-size: 12px;
  font-weight: 600;
`;

/** One legend of a split-legend button: a lamp of its own. */
export function LegendSection({ title, legend, defaultLabel, defaultColor, ctx, theme, onChange }: LegendProps) {
  const set = (patch: Partial<Legend>, field: string) => onChange(withPatch(legend, patch), field);
  const onText = (text: string | undefined) => set({ text: text ?? "" }, "text");
  const onColor = (color: string | undefined) => set({ color }, "color");
  const onLit = (litWhen: Condition | undefined) => set({ litWhen }, "litWhen");
  const onBlink = (blinkWhen: Condition | undefined) => set({ blinkWhen }, "blinkWhen");
  const onHeld = (held: boolean) => set({ litWhileHeld: held || undefined }, "litWhileHeld");
  const onPending = (pendingMs: number | undefined) => set({ pendingMs: pendingMs || undefined }, "pendingMs");
  return (
    <PanelSection>
      <h3>{title}</h3>
      <TemplateRow label="Legend" value={legend.text} onChange={onText} placeholder="e.g. FAULT" ctx={ctx} maxLength={24} />
      <ColorRow label="Color" value={legend.color} onChange={onColor} theme={theme} defaultLabel={defaultLabel} defaultColor={defaultColor} />
      <CheckField checked={legend.litWhileHeld ?? false} onChange={onHeld} label="Light while held" />
      <SubHead>Lit when</SubHead>
      <ConditionEditor value={legend.litWhen} onChange={onLit} ctx={ctx} emptyText="Not by a condition. Choose a field to light it when…" />
      <SubHead>Blinking when</SubHead>
      <ConditionEditor value={legend.blinkWhen} onChange={onBlink} ctx={ctx} emptyText="Not by a condition. Choose a field to blink it when… (e.g. spooling)" />
      <Row label="Blink after a press (ms)">
        {(id) => <NumberField id={id} value={legend.pendingMs} onChange={onPending} min={0} max={10000} integer placeholder="off" />}
      </Row>
      <Hint>After a press it blinks until this runs out or this legend's own conditions change: quick feedback while the game catches up.</Hint>
    </PanelSection>
  );
}

// ---------- Toggle states ----------

const ANIMATIONS: Option<Animation | "">[] = [
  { value: "", label: "None" },
  { value: "pulse", label: "Pulse" },
  { value: "blink", label: "Blink" },
];

interface ToggleStateProps {
  title: string;
  hint: string;
  state: ToggleState | undefined;
  defaultLabel: string;
  defaultColor: string;
  ctx: ValueContext;
  theme?: Record<string, string>;
  /** Undefined removes the state (it needs a condition). */
  onChange: (state: ToggleState | undefined, field: string) => void;
  /** Whether the widget has a second line to change. Default: yes. */
  sublabel?: boolean;
}

/** A toggle's active or processing state: when it applies and what it changes. */
export function ToggleStateSection({ title, hint, state, defaultLabel, defaultColor, ctx, theme, onChange, sublabel = true }: ToggleStateProps) {
  const onWhen = (when: Condition | undefined) => onChange(when ? { ...state, when } : undefined, "when");
  const set = (patch: Partial<ToggleState>, field: string) => state && onChange(withPatch(state, patch), field);
  const onLabel = (label: string | undefined) => set({ label }, "label");
  const onSublabel = (sublabel: string | undefined) => set({ sublabel }, "sublabel");
  const onColor = (color: string | undefined) => set({ color }, "color");
  const onAnimation = (animation: Animation | "") => set({ animation: animation || undefined }, "animation");
  return (
    <PanelSection>
      <h3>{title}</h3>
      <Hint>{hint}</Hint>
      <ConditionEditor value={state?.when} onChange={onWhen} ctx={ctx} emptyText={`Not used. Choose a field to make it ${title.toLowerCase()} when…`} />
      {state && (
        <>
          <TemplateRow label="Label" value={state.label} onChange={onLabel} placeholder="as in standby" ctx={ctx} />
          {sublabel && <TemplateRow label="Second line" value={state.sublabel} onChange={onSublabel} placeholder="as in standby" ctx={ctx} />}
          <ColorRow label="Color" value={state.color} onChange={onColor} theme={theme} defaultLabel={defaultLabel} defaultColor={defaultColor} />
          <Row label="Animation">{(id) => <SelectField id={id} value={state.animation ?? ""} options={ANIMATIONS} onChange={onAnimation} />}</Row>
        </>
      )}
    </PanelSection>
  );
}

export function PendingField({ value, onChange }: { value: number | undefined; onChange: (ms: number | undefined) => void }) {
  const onMs = (ms: number | undefined) => onChange(ms || undefined);
  return (
    <PanelSection>
      <h3>Pending after a press</h3>
      <Row label="Timeout (ms)">{(id) => <NumberField id={id} value={value} onChange={onMs} min={0} max={10000} integer placeholder="off" />}</Row>
      <Hint>Shows processing right after a press, until a state's condition changes or this runs out. Gives instant feedback while the game catches up.</Hint>
    </PanelSection>
  );
}

// ---------- Memo lines ----------

interface MemoProps {
  lines: MemoLine[];
  defaultColor: string;
  ctx: ValueContext;
  theme?: Record<string, string>;
  onChange: (lines: MemoLine[], field: string) => void;
}

export function MemoLinesFields({ lines, defaultColor, ctx, theme, onChange }: MemoProps) {
  const add = () => onChange([...lines, { text: "MEMO" }], "add");
  return (
    <>
      {lines.map((line, i) => (
        <MemoLineSection key={i} index={i} line={line} lines={lines} defaultColor={defaultColor} ctx={ctx} theme={theme} onChange={onChange} />
      ))}
      <PanelSection>
        {lines.length === 0 && <Hint>No lines yet.</Hint>}
        <Inline>
          <PanelButton type="button" onClick={add}>
            Add a line
          </PanelButton>
        </Inline>
      </PanelSection>
    </>
  );
}

function MemoLineSection({ index, line, lines, defaultColor, ctx, theme, onChange }: MemoProps & { index: number; line: MemoLine }) {
  const set = (patch: Partial<MemoLine>, field: string) => onChange(replaceAt(lines, index, withPatch(line, patch)), `${index}.${field}`);
  const onText = (text: string | undefined) => set({ text: text ?? "" }, "text");
  const onColor = (color: string | undefined) => set({ color }, "color");
  const onWhen = (when: Condition | undefined) => set({ when }, "when");
  const up = () => onChange(moveBy(lines, index, -1), "move");
  const down = () => onChange(moveBy(lines, index, 1), "move");
  const remove = () => onChange(removeAt(lines, index), "remove");
  return (
    <PanelSection>
      <SectionHead>
        <h3>Line {index + 1}</h3>
        <Inline>
          <PanelButton type="button" onClick={up} disabled={index === 0} aria-label={`Move line ${index + 1} up`}>
            ↑
          </PanelButton>
          <PanelButton type="button" onClick={down} disabled={index === lines.length - 1} aria-label={`Move line ${index + 1} down`}>
            ↓
          </PanelButton>
          <PanelButton type="button" onClick={remove} aria-label={`Remove line ${index + 1}`}>
            Remove
          </PanelButton>
        </Inline>
      </SectionHead>
      <TemplateRow label="Text" value={line.text} onChange={onText} placeholder="e.g. PARK BRK" ctx={ctx} />
      <ColorRow label="Color" value={line.color} onChange={onColor} theme={theme} defaultLabel="Active" defaultColor={defaultColor} />
      <ConditionEditor value={line.when} onChange={onWhen} ctx={ctx} emptyText="Always shown. Choose a field to show it only when…" />
    </PanelSection>
  );
}
