import styled from "@emotion/styled";
import type { InputRef } from "antd";
import { useRef, useState, type ChangeEvent, type MouseEvent, type ReactNode } from "react";
import { insertAt, placeholderFor, renderTemplate } from "../layout/template";
import type { Animation, Condition, DataBinding, Legend, TextAlign, ToggleState, VerticalAlign, ValueFormat, ValueRef, Zone } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { ColorField, ThemeColorPicker } from "./ColorField";
import { ConditionEditor } from "./ConditionEditor";
import { FieldPicker } from "./FieldPicker";
import { CheckField, Hint, Inline, Input, NumberField, PanelButton, PanelSection, Row, SectionHead, SelectField, TextField, type Option } from "./controls";
import { removeAt, replaceAt } from "./listOps";
import { patchState, withPatch } from "./ops";
import { useEditor } from "./store";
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

const isNumber = (kind: ValueKind) => kind === "number";
const isNumberOrBoolean = (kind: ValueKind) => kind === "number" || kind === "boolean";

/** A yes/no value's choices, as ValueFormat.enumLabels names them, and what they show as without a label. */
const BOOLEAN_VALUES = ["true", "false"];
const BOOLEAN_NAMES: Record<string, string> = { true: "Yes", false: "No" };

interface ValueSectionProps {
  title?: string;
  value: DataBinding | undefined;
  onChange: (value: DataBinding | undefined, field: string) => void;
  ctx: ValueContext;
  theme?: Record<string, string>;
  /** Bars and gauges: a range and color zones, and only number fields. */
  ranged?: boolean;
  /** With `ranged`: yes/no fields too, which have no range. */
  booleans?: boolean;
  /** With `ranged`: offers color zones. Default true; off for widgets colored another way (a vital's limits). */
  zoned?: boolean;
  emptyText?: string;
}

/** The value a widget shows: the field, how it's written and, for bars and gauges, its range and zones. */
export function ValueSection({ title = "Value", value, onChange, ctx, theme, ranged, booleans, zoned = true, emptyText = "Not bound to a field" }: ValueSectionProps) {
  const { data: schema } = useSchema();
  const kind = value && schema ? fieldAt(schema, value.section, value.path) : undefined;
  const isBoolean = kind?.kind === "boolean";
  const onRef = (ref: ValueRef | undefined, node?: FieldNode) => {
    if (!ref) return onChange(undefined, "value");
    // Keep the format, range and zones when only the field changes; a yes/no field has no range or zones.
    const next: DataBinding = { ...value, ...ref };
    if (node?.kind === "boolean") return onChange(withPatch(next, { range: undefined, zones: undefined }), "value");
    onChange(ranged && !next.range ? { ...next, range: { min: 0, max: 100 } } : next, "value");
  };
  const patch = (p: Partial<DataBinding>, field: string) => value && onChange(withPatch(value, p), `value.${field}`);
  return (
    <>
      <PanelSection>
        <h3>{title}</h3>
        <ValueRefField value={value} onChange={onRef} sections={ctx.sections} accept={ranged ? (booleans ? isNumberOrBoolean : isNumber) : undefined} emptyText={emptyText} />
        {value && <FormatFields binding={value} enumValues={isBoolean ? BOOLEAN_VALUES : kind?.enumValues} onPatch={patch} />}
      </PanelSection>
      {value && ranged && !(booleans && isBoolean) && (
        <PanelSection>
          <h3>{zoned ? "Range and zones" : "Range"}</h3>
          {kind && kind.kind !== "number" && <Hint>This field isn't a number.</Hint>}
          <RangeFields binding={value} ctx={ctx} theme={theme} onPatch={patch} zoned={zoned} />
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

/** How a value is written: decimals, unit, scale, show limits and the labels of its choices (the Data tab). */
export function FormatFields({ binding, enumValues, onPatch }: FormatProps) {
  const format = binding.format ?? {};
  const set = (patch: Partial<ValueFormat>, field: string) => {
    const next = withPatch(format, patch);
    onPatch({ format: Object.keys(next).length > 0 ? next : undefined }, `format.${field}`);
  };
  const onDecimals = (decimals: number | undefined) => set({ decimals }, "decimals");
  const onUnit = (unit: string | undefined) => set({ unit }, "unit");
  const onScale = (scale: number | undefined) => set({ scale }, "scale");
  const onShowMin = (showMin: number | undefined) => set({ showMin }, "showMin");
  const onShowMax = (showMax: number | undefined) => set({ showMax }, "showMax");
  const onShowAbsolute = (on: boolean) => set({ showAbsolute: on || undefined }, "showAbsolute");
  const onMissingText = (missingText: string | undefined) => set({ missingText }, "missingText");
  const onEnumLabel = (e: ChangeEvent<HTMLInputElement>) => {
    const value = e.currentTarget.dataset.value!;
    const labels = withPatch(format.enumLabels ?? {}, { [value]: e.target.value === "" ? undefined : e.target.value });
    set({ enumLabels: Object.keys(labels).length > 0 ? labels : undefined }, `enum.${value}`);
  };

  return (
    <>
      <Row label="Decimals">{(id) => <NumberField id={id} value={format.decimals} onChange={onDecimals} min={0} max={6} integer placeholder="as is" />}</Row>
      <Row label="Unit">{(id) => <TextField id={id} value={format.unit} onChange={onUnit} placeholder="e.g. m/s" maxLength={12} />}</Row>
      <Hint>Written right after the number, as typed. For a gap, start it with a space.</Hint>
      <Row label="Scale">{(id) => <NumberField id={id} value={format.scale} onChange={onScale} placeholder="1 (e.g. 100 for 0–1 → %)" />}</Row>
      <Row label="Show from">{(id) => <NumberField id={id} value={format.showMin} onChange={onShowMin} placeholder="no limit" />}</Row>
      <Row label="Show up to">{(id) => <NumberField id={id} value={format.showMax} onChange={onShowMax} placeholder="no limit" />}</Row>
      <CheckField checked={format.showAbsolute ?? false} onChange={onShowAbsolute} label="Ignore the sign (compare the size)" />
      <Hint>
        Numbers outside these limits show as missing. In the game's units (before scale), like the range. Ignoring the sign suits values that go both ways: for vertical speed, from 1 hides −1…1 and up to 1000
        hides beyond ±1000.
      </Hint>
      <Row label="When missing">{(id) => <TextField id={id} value={format.missingText} onChange={onMissingText} placeholder="—" maxLength={12} />}</Row>
      <Hint>Shown when the value is missing or outside the limits. A single space shows nothing.</Hint>
      {enumValues && enumValues.length > 0 && (
        <>
          <Hint>{enumValues === BOOLEAN_VALUES ? "Texts for yes and no." : "Labels for the choices (empty: the name as the game sends it)."}</Hint>
          {enumValues.map((v) => (
            <Row key={v} label={enumValues === BOOLEAN_VALUES ? BOOLEAN_NAMES[v] : v.replace(/^[A-Z0-9]+(?:_[A-Z0-9]+)*?_(?=[A-Z0-9]+$)/, "")}>
              {(id) => <Input id={id} type="text" data-value={v} value={format.enumLabels?.[v] ?? ""} onChange={onEnumLabel} placeholder={enumValues === BOOLEAN_VALUES ? BOOLEAN_NAMES[v] : v} title={v} />}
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
  zoned: boolean;
}

function RangeFields({ binding, ctx, theme, onPatch, zoned }: RangeProps) {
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
      {zoned && (
        <>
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
      )}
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
  /** Offer a box around the legend (the lower one, as on an airliner's panel). */
  boxable?: boolean;
}

const SubHead = styled.h4`
  margin: 6px 0 0;
  color: var(--ant-color-text-secondary);
  font-size: 12px;
  font-weight: 600;
`;

/** One legend of a split-legend button, how it looks (Look tab). */
export function LegendLookSection({ title, legend, defaultLabel, defaultColor, ctx, theme, onChange, boxable }: LegendProps) {
  const set = (patch: Partial<Legend>, field: string) => onChange(withPatch(legend, patch), field);
  const onText = (text: string | undefined) => set({ text: text ?? "" }, "text");
  const onColor = (color: string | undefined) => set({ color }, "color");
  const onBoxed = (boxed: boolean) => set({ boxed: boxed || undefined }, "boxed");
  return (
    <PanelSection>
      <h3>{title}</h3>
      <TemplateRow label="Legend" value={legend.text} onChange={onText} placeholder="e.g. FAULT" ctx={ctx} maxLength={24} />
      <ColorRow label="Color" value={legend.color} onChange={onColor} theme={theme} defaultLabel={defaultLabel} defaultColor={defaultColor} />
      {boxable && <CheckField checked={legend.boxed ?? false} onChange={onBoxed} label="Box around the legend" />}
    </PanelSection>
  );
}

/** One legend of a split-legend button, when it lights (Data tab): a lamp of its own. */
export function LegendDataSection({ title, legend, ctx, onChange }: Pick<LegendProps, "title" | "legend" | "ctx" | "onChange">) {
  const set = (patch: Partial<Legend>, field: string) => onChange(withPatch(legend, patch), field);
  const onLit = (litWhen: Condition | undefined) => set({ litWhen }, "litWhen");
  const onBlink = (blinkWhen: Condition | undefined) => set({ blinkWhen }, "blinkWhen");
  const onHeld = (held: boolean) => set({ litWhileHeld: held || undefined }, "litWhileHeld");
  const onPending = (pendingMs: number | undefined) => set({ pendingMs: pendingMs || undefined }, "pendingMs");
  const onSteady = (pendingSteady: true | undefined) => set({ pendingSteady }, "pendingSteady");
  return (
    <PanelSection>
      <h3>{title}</h3>
      <CheckField checked={legend.litWhileHeld ?? false} onChange={onHeld} label="Light while held" />
      <SubHead>Lit when</SubHead>
      <ConditionEditor value={legend.litWhen} onChange={onLit} ctx={ctx} emptyText="Not by a condition. Choose a field to light it when…" />
      <SubHead>Blinking when</SubHead>
      <ConditionEditor value={legend.blinkWhen} onChange={onBlink} ctx={ctx} emptyText="Not by a condition. Choose a field to blink it when… (e.g. spooling)" />
      <Row label="After a press (ms)">
        {(id) => <NumberField id={id} value={legend.pendingMs} onChange={onPending} min={0} max={10000} integer placeholder="off" />}
      </Row>
      <SteadyField value={legend.pendingSteady} onChange={onSteady} label="Steady after a press (no blinking)" />
      <Hint>After a press it blinks (or lights steadily) until this runs out or this legend's own conditions change: quick feedback while the game catches up.</Hint>
    </PanelSection>
  );
}

// ---------- Toggle states ----------

const ANIMATIONS: Option<Animation | "">[] = [
  { value: "", label: "None" },
  { value: "pulse", label: "Pulse" },
  { value: "blink", label: "Blink" },
];

/** Which state of a button: active, or processing (checked first, and shown after a press). */
export type StateName = "active" | "processing";

const STATE_TITLES: Record<StateName, string> = { active: "Active", processing: "Processing" };

interface StateLookProps {
  /** Whose state, for a widget with several controls (e.g. "Left switch"). */
  owner?: string;
  name: StateName;
  state: ToggleState | undefined;
  defaultLabel: string;
  defaultColor: string;
  ctx: ValueContext;
  theme?: Record<string, string>;
  /** Undefined once nothing is set (neither a look nor a condition). */
  onChange: (state: ToggleState | undefined, field: string) => void;
  /** Whether the widget has a second line to change. Default: yes. */
  sublabel?: boolean;
}

const stateTitle = (name: StateName, owner?: string) => (owner ? `${owner}: ${STATE_TITLES[name].toLowerCase()}` : STATE_TITLES[name]);

/** When the look shows: by the condition in the Data tab (or, for processing, after a press). */
function stateLookHint(name: StateName, state: ToggleState | undefined): string {
  if (name === "processing") {
    return state?.when
      ? "Shown while the Processing condition (Data tab) matches, and after a press while pending."
      : "Shown after a press while pending (Data tab), or once it has a Processing condition there.";
  }
  return state?.when ? "Shown while the Active condition (Data tab) matches." : "Shown while the Active condition (Data tab) matches. There's none yet: only the preview above shows it.";
}

/** What a button's active or processing state changes (Look tab); unset parts look as in standby. */
export function StateLookSection({ owner, name, state, defaultLabel, defaultColor, ctx, theme, onChange, sublabel = true }: StateLookProps) {
  const set = (patch: Partial<ToggleState>, field: string) => onChange(patchState(state, patch), field);
  const onLabel = (value: string | undefined) => set({ label: value }, "label");
  const onSublabel = (value: string | undefined) => set({ sublabel: value }, "sublabel");
  const onColor = (color: string | undefined) => set({ color }, "color");
  const onAnimation = (animation: Animation | "") => set({ animation: animation || undefined }, "animation");
  const hasLook = state !== undefined && (state.label !== undefined || state.sublabel !== undefined || state.color !== undefined || state.animation !== undefined);
  const reset = () => set({ label: undefined, sublabel: undefined, color: undefined, animation: undefined }, "look");
  return (
    <PanelSection>
      <SectionHead>
        <h3>{stateTitle(name, owner)} look</h3>
        {hasLook && (
          <PanelButton type="button" onClick={reset} title="Look as in standby">
            Reset
          </PanelButton>
        )}
      </SectionHead>
      <Hint>{stateLookHint(name, state)}</Hint>
      <TemplateRow label="Label" value={state?.label} onChange={onLabel} placeholder="as in standby" ctx={ctx} />
      {sublabel && <TemplateRow label="Second line" value={state?.sublabel} onChange={onSublabel} placeholder="as in standby" ctx={ctx} />}
      <ColorRow label="Color" value={state?.color} onChange={onColor} theme={theme} defaultLabel={defaultLabel} defaultColor={defaultColor} />
      <Row label="Animation">{(id) => <SelectField id={id} value={state?.animation ?? ""} options={ANIMATIONS} onChange={onAnimation} />}</Row>
    </PanelSection>
  );
}

// ---------- Lamps' unlit look ----------

/** One text of a lamp's unlit look: its label in the editor and the text it shares while lit. */
export interface UnlitText {
  label: string;
  /** The lit (shared) text, to start from when the unlit text is first made different. */
  shared: string | undefined;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  maxLength?: number;
}

interface UnlitLookProps {
  title?: string;
  hint?: string;
  texts: UnlitText[];
  color: string | undefined;
  onColor: (color: string | undefined) => void;
  colorLabel?: string;
  defaultLabel: string;
  defaultColor: string;
  /** Clears the whole unlit look. */
  onReset: () => void;
  /** Sets every unlit text at once (the shared text, or none). */
  onTexts: (texts: (string | undefined)[]) => void;
  ctx: ValueContext;
  theme?: Record<string, string>;
}

/**
 * How a lamp looks while unlit (Look tab). The text is shared with the lit state unless "Different
 * text when unlit" is checked; unchecking it shares it again.
 */
export function UnlitLookSection({ title = "Unlit look", hint = "Shown while the Lit when condition (Data tab) doesn't match.", texts, color, onColor, colorLabel = "Color", defaultLabel, defaultColor, onReset, onTexts, ctx, theme }: UnlitLookProps) {
  const ownText = texts.some((t) => t.value !== undefined);
  const hasLook = ownText || color !== undefined;
  // Start from the shared text, so it's edited rather than typed again ("" while it's empty).
  const onOwnText = (on: boolean) => onTexts(texts.map((t) => (on ? (t.shared ?? "") : undefined)));
  return (
    <PanelSection>
      <SectionHead>
        <h3>{title}</h3>
        {hasLook && (
          <PanelButton type="button" onClick={onReset} title="The default unlit look">
            Reset
          </PanelButton>
        )}
      </SectionHead>
      <Hint>{hint}</Hint>
      {texts.length > 0 && <CheckField checked={ownText} onChange={onOwnText} label="Different text when unlit" />}
      {ownText &&
        texts.map((t) => (
          // An emptied field stays different (shows nothing) until the box is unchecked.
          <TemplateRow key={t.label} label={t.label} value={t.value} onChange={(v) => t.onChange(v ?? "")} placeholder="empty" ctx={ctx} maxLength={t.maxLength} />
        ))}
      <ColorRow label={colorLabel} value={color} onChange={onColor} theme={theme} defaultLabel={defaultLabel} defaultColor={defaultColor} />
    </PanelSection>
  );
}

interface StateConditionProps {
  owner?: string;
  name: StateName;
  hint: string;
  state: ToggleState | undefined;
  ctx: ValueContext;
  onChange: (state: ToggleState | undefined, field: string) => void;
}

/** When a button's active or processing state applies (Data tab). Its look stays when the condition is removed. */
export function StateConditionSection({ owner, name, hint, state, ctx, onChange }: StateConditionProps) {
  const onWhen = (when: Condition | undefined) => onChange(patchState(state, { when }), "when");
  return (
    <PanelSection>
      <h3>{stateTitle(name, owner)} when</h3>
      <Hint>{hint}</Hint>
      <ConditionEditor value={state?.when} onChange={onWhen} ctx={ctx} emptyText={`Never ${STATE_TITLES[name].toLowerCase()} by a condition. Choose a field to make it ${STATE_TITLES[name].toLowerCase()} when…`} />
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
