import styled from "@emotion/styled";
import { useCallback, useMemo, type ChangeEvent, type MouseEvent } from "react";
import { renderTemplate } from "../layout/template";
import type { BarOptions, DataBinding, GaugeOptions, IconRef, ReadoutOptions, TextAlign, ValueFormat, ValueRef, Widget, WidgetType, Zone } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { ColorField } from "./ColorField";
import { IconField } from "./IconField";
import { CheckField, Hint, Inline, Input, NumberField, PanelSection, Row, SelectField, SmallButton, TextField, type Option } from "./controls";
import { withDefaultRange, withPatch } from "./ops";
import { fieldAt, suggestType, typesFor, type FieldNode, type ValueKind } from "./schema";
import { useSchema } from "./useServerData";
import { ValueRefField } from "./ValueRefField";

export type WidgetPatch = Partial<Omit<Widget, "id" | "position">>;

export interface PanelProps {
  widget: Widget;
  ctx: ValueContext;
  theme?: Record<string, string>;
  /** `field` names what changed, so quick changes to one field are one undo step. */
  onPatch: (patch: WidgetPatch, field: string) => void;
  onChangeType: (type: WidgetType) => void;
}

const TYPE_LABELS: Record<WidgetType, string> = {
  button: "Button",
  toggle: "Toggle",
  indicator: "Indicator (lamp)",
  bar: "Bar",
  gauge: "Gauge",
  readout: "Readout",
  label: "Label",
};

const Preview = styled.output`
  padding: 4px 8px;
  border-radius: 5px;
  background: #0f1216;
  color: #3dd68c;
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

const isNumber = (kind: ValueKind) => kind === "number";

const ALIGNMENTS: Option<TextAlign>[] = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
];

/** Text, binding, format, range and zones, and the per-type display options. */
export function ContentPanel({ widget, ctx, theme, onPatch, onChangeType }: PanelProps) {
  const { data: schema } = useSchema();
  const binding = widget.binding;
  const kind = binding && schema ? fieldAt(schema, binding.section, binding.path) : undefined;
  const typeOptions = useMemo<Option<WidgetType>[]>(() => {
    const fits = kind ? typesFor(kind.kind) : undefined;
    return (Object.keys(TYPE_LABELS) as WidgetType[]).map((t) => ({
      value: t,
      label: fits && !fits.includes(t) ? `${TYPE_LABELS[t]} (needs a number)` : TYPE_LABELS[t],
    }));
  }, [kind]);

  const onText = useCallback((text: string | undefined) => onPatch({ text }, "text"), [onPatch]);
  const onSubtitle = useCallback((subtitle: string | undefined) => onPatch({ subtitle }, "subtitle"), [onPatch]);
  const onAlign = useCallback((align: TextAlign) => onPatch({ align: align === "center" ? undefined : align }, "align"), [onPatch]);
  const onIcon = useCallback((icon: IconRef | undefined) => onPatch({ icon }, "icon"), [onPatch]);
  const onBinding = useCallback(
    (ref: ValueRef | undefined, node?: FieldNode) => {
      if (!ref) {
        onPatch({ binding: undefined }, "binding");
        return;
      }
      // Keep the format, range and zones when only the field changes.
      onPatch({ binding: withDefaultRange(widget.type, { ...binding, ...ref }) }, "binding");
      // A label shows no value: a first field turns it into what suits the value.
      if (node && !binding && widget.type === "label") onChangeType(suggestType(node.kind));
    },
    [binding, onPatch, onChangeType, widget.type],
  );
  const patchBinding = useCallback(
    (patch: Partial<DataBinding>, field: string) => binding && onPatch({ binding: withPatch(binding, patch) }, `binding.${field}`),
    [binding, onPatch],
  );

  const preview = widget.text ? renderTemplate(widget.text, ctx, binding) : "";
  const subtitlePreview = widget.subtitle ? renderTemplate(widget.subtitle, ctx, binding) : "";
  const suggestion = kind && suggestType(kind.kind) !== widget.type && !typesFor(kind.kind).includes(widget.type) ? suggestType(kind.kind) : null;
  const useSuggestion = useCallback(() => suggestion && onChangeType(suggestion), [suggestion, onChangeType]);

  return (
    <>
      <PanelSection>
        <h3>Widget</h3>
        <Row label="Type">{(id) => <SelectField id={id} value={widget.type} options={typeOptions} onChange={onChangeType} />}</Row>
        {suggestion && (
          <Hint>
            A {TYPE_LABELS[widget.type].toLowerCase()} can't show this field.{" "}
            <SmallButton type="button" onClick={useSuggestion}>
              Make it a {TYPE_LABELS[suggestion].toLowerCase()}
            </SmallButton>
          </Hint>
        )}
        <Row label="Text">{(id) => <TextField id={id} value={widget.text} onChange={onText} placeholder="e.g. GEAR or {value}" />}</Row>
        <Hint>
          <code>{"{value}"}</code> is the bound value, <code>{"{vehicle.some.field:1}"}</code> any field with 1 decimal. A line break: <code>\n</code>.
        </Hint>
        {widget.text && preview !== widget.text && <Preview aria-label="Text preview">{preview}</Preview>}
        <Row label="Subtitle">{(id) => <TextField id={id} value={widget.subtitle} onChange={onSubtitle} placeholder="a smaller second line" />}</Row>
        {widget.subtitle && subtitlePreview !== widget.subtitle && <Preview aria-label="Subtitle preview">{subtitlePreview}</Preview>}
        <Row label="Align">{(id) => <SelectField id={id} value={widget.align ?? "center"} options={ALIGNMENTS} onChange={onAlign} />}</Row>
        <IconField value={widget.icon} onChange={onIcon} />
      </PanelSection>

      <PanelSection>
        <h3>Value</h3>
        <ValueRefField value={binding} onChange={onBinding} sections={ctx.sections} emptyText="Not bound to a field" />
        {binding && <FormatFields binding={binding} enumValues={kind?.enumValues} onPatch={patchBinding} />}
      </PanelSection>

      {binding && (widget.type === "bar" || widget.type === "gauge") && (
        <PanelSection>
          <h3>Range and zones</h3>
          {kind && kind.kind !== "number" && <Hint>Bars and gauges need a number; this field isn't one.</Hint>}
          <RangeFields binding={binding} ctx={ctx} theme={theme} onPatch={patchBinding} />
        </PanelSection>
      )}

      {widget.type === "bar" && <BarFields options={(widget.display ?? {}) as Partial<BarOptions>} onPatch={onPatch} />}
      {widget.type === "gauge" && <GaugeFields options={(widget.display ?? {}) as Partial<GaugeOptions>} onPatch={onPatch} />}
      {widget.type === "readout" && <ReadoutFields options={(widget.display ?? {}) as Partial<ReadoutOptions>} onPatch={onPatch} />}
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
  const set = useCallback(
    (patch: Partial<ValueFormat>, field: string) => {
      const next = withPatch(format, patch);
      onPatch({ format: Object.keys(next).length > 0 ? next : undefined }, `format.${field}`);
    },
    [format, onPatch],
  );
  const onDecimals = useCallback((decimals: number | undefined) => set({ decimals }, "decimals"), [set]);
  const onUnit = useCallback((unit: string | undefined) => set({ unit }, "unit"), [set]);
  const onScale = useCallback((scale: number | undefined) => set({ scale }, "scale"), [set]);
  const onEnumLabel = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const value = e.currentTarget.dataset.value!;
      const labels = withPatch(format.enumLabels ?? {}, { [value]: e.target.value === "" ? undefined : e.target.value });
      set({ enumLabels: Object.keys(labels).length > 0 ? labels : undefined }, `enum.${value}`);
    },
    [format.enumLabels, set],
  );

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
  const onMin = useCallback((min: number | undefined) => onPatch({ range: { ...range, min: min ?? 0 } }, "range.min"), [range, onPatch]);
  const onMax = useCallback((max: number | undefined) => onPatch({ range: { ...range, max: max ?? 100 } }, "range.max"), [range, onPatch]);
  const onMaxRef = useCallback((max: ValueRef | undefined) => onPatch({ range: { ...range, max: max ?? 100 } }, "range.maxRef"), [range, onPatch]);
  const onMaxMode = useCallback(
    (fromField: boolean) => onPatch({ range: { ...range, max: fromField ? { section: binding.section, path: "" } : 100 } }, "range.mode"),
    [range, binding.section, onPatch],
  );

  const zones = binding.zones ?? [];
  const setZones = useCallback((next: Zone[], field: string) => onPatch({ zones: next.length > 0 ? next : undefined }, field), [onPatch]);
  const addZone = useCallback(() => setZones([...zones, { from: range.min, to: range.min, color: "#f85149" }], "zones.add"), [zones, range.min, setZones]);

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
        <SmallButton type="button" onClick={addZone}>
          Add a zone
        </SmallButton>
      </Inline>
    </>
  );
}

function ZoneEditor({ index, zone, zones, theme, onChange }: { index: number; zone: Zone; zones: Zone[]; theme?: Record<string, string>; onChange: (zones: Zone[], field: string) => void }) {
  const set = useCallback(
    (patch: Partial<Zone>, field: string) => onChange(zones.map((z, i) => (i === index ? { ...z, ...patch } : z)), `zones.${index}.${field}`),
    [zones, index, onChange],
  );
  const onFrom = useCallback((from: number | undefined) => set({ from: from ?? 0 }, "from"), [set]);
  const onTo = useCallback((to: number | undefined) => set({ to: to ?? 0 }, "to"), [set]);
  const onColor = useCallback((color: string | undefined) => set({ color: color ?? "#f85149" }, "color"), [set]);
  const remove = useCallback((e: MouseEvent) => {
    e.preventDefault();
    onChange(zones.filter((_, i) => i !== index), "zones.remove");
  }, [zones, index, onChange]);
  return (
    <ZoneRow>
      <NumberField value={zone.from} onChange={onFrom} placeholder="from" />
      <NumberField value={zone.to} onChange={onTo} placeholder="to" />
      <ColorField value={zone.color} onChange={onColor} theme={theme} clearable={false} />
      <SmallButton type="button" onClick={remove} aria-label={`Remove zone ${index + 1}`}>
        ×
      </SmallButton>
    </ZoneRow>
  );
}

type DisplayPatch = (patch: WidgetPatch, field: string) => void;

function useDisplay<T extends object>(options: Partial<T>, onPatch: DisplayPatch) {
  return useCallback((patch: Partial<T>, field: string) => onPatch({ display: withPatch(options, patch) as unknown as Widget["display"] }, `display.${field}`), [options, onPatch]);
}

/** The "Smooth changes" checkbox: on by default, so only `false` is stored. */
function useSmooth<T extends { smooth?: boolean }>(set: (patch: Partial<T>, field: string) => void) {
  return useCallback((on: boolean) => set({ smooth: on ? undefined : false } as Partial<T>, "smooth"), [set]);
}

/** A memoized change handler for one option: `false` checkboxes are left out of the layout. */
function useSetter<T extends object, K extends keyof T & string>(set: (patch: Partial<T>, field: string) => void, key: K) {
  return useCallback((value: T[K] | undefined) => set({ [key]: value === false ? undefined : value } as Partial<T>, key), [set, key]);
}

const BAR_ORIENTATIONS: Option<BarOptions["orientation"]>[] = [
  { value: "horizontal", label: "Horizontal" },
  { value: "vertical", label: "Vertical" },
];
const BAR_LOOKS: Option<BarOptions["look"]>[] = [
  { value: "continuous", label: "Continuous" },
  { value: "segmented", label: "Segmented" },
];
const BAR_VALUES: Option<NonNullable<BarOptions["showValue"]>>[] = [
  { value: "none", label: "No number" },
  { value: "inside", label: "On the bar" },
  { value: "end", label: "After the bar" },
];

function BarFields({ options, onPatch }: { options: Partial<BarOptions>; onPatch: DisplayPatch }) {
  const set = useDisplay<BarOptions>(options, onPatch);
  const onOrientation = useSetter(set, "orientation");
  const onLook = useSetter(set, "look");
  const onSegments = useSetter(set, "segments");
  const onShowValue = useSetter(set, "showValue");
  const onReverse = useSetter(set, "reverse");
  const onSmooth = useSmooth(set);
  return (
    <PanelSection>
      <h3>Bar</h3>
      <Row label="Direction">{(id) => <SelectField id={id} value={options.orientation ?? "horizontal"} options={BAR_ORIENTATIONS} onChange={onOrientation} />}</Row>
      <Row label="Look">{(id) => <SelectField id={id} value={options.look ?? "continuous"} options={BAR_LOOKS} onChange={onLook} />}</Row>
      {options.look === "segmented" && (
        <Row label="Segments">{(id) => <NumberField id={id} value={options.segments} onChange={onSegments} min={2} max={40} integer placeholder="10" />}</Row>
      )}
      <Row label="Number">{(id) => <SelectField id={id} value={options.showValue ?? "none"} options={BAR_VALUES} onChange={onShowValue} />}</Row>
      <CheckField checked={options.reverse ?? false} onChange={onReverse} label="Fill from the other end" />
      <CheckField checked={options.smooth !== false} onChange={onSmooth} label="Smooth changes (glide between values, calm the number)" />
    </PanelSection>
  );
}

const GAUGE_LOOKS: Option<GaugeOptions["look"]>[] = [
  { value: "arc", label: "Arc" },
  { value: "ring", label: "Ring" },
  { value: "needle", label: "Needle dial" },
];

type Ticks = NonNullable<GaugeOptions["ticks"]>;

function GaugeFields({ options, onPatch }: { options: Partial<GaugeOptions>; onPatch: DisplayPatch }) {
  const set = useDisplay<GaugeOptions>(options, onPatch);
  const ticks = options.ticks;
  const setTicks = useCallback(
    (patch: Partial<Ticks>, field: string) => {
      const next = withPatch(ticks ?? { major: 0 }, patch);
      set({ ticks: next.major ? next : undefined }, `ticks.${field}`);
    },
    [ticks, set],
  );
  const onLook = useSetter(set, "look");
  const onSweep = useSetter(set, "sweep");
  const onShowValue = useSetter(set, "showValue");
  const onMajor = useSetter<Ticks, "major">(setTicks, "major");
  const onMinor = useSetter<Ticks, "minor">(setTicks, "minor");
  const onLabels = useSetter<Ticks, "labels">(setTicks, "labels");
  const onSmooth = useSmooth(set);
  return (
    <PanelSection>
      <h3>Gauge</h3>
      <Row label="Look">{(id) => <SelectField id={id} value={options.look ?? "arc"} options={GAUGE_LOOKS} onChange={onLook} />}</Row>
      <Row label="Sweep (°)">{(id) => <NumberField id={id} value={options.sweep} onChange={onSweep} min={30} max={360} integer placeholder="240" />}</Row>
      <Row label="Major ticks">{(id) => <NumberField id={id} value={ticks?.major} onChange={onMajor} min={0} max={50} integer placeholder="none" />}</Row>
      {ticks?.major ? (
        <>
          <Row label="Minor ticks">{(id) => <NumberField id={id} value={ticks.minor} onChange={onMinor} min={0} max={20} integer placeholder="none" />}</Row>
          <CheckField checked={ticks.labels ?? false} onChange={onLabels} label="Numbers at the major ticks" />
        </>
      ) : null}
      <CheckField checked={options.showValue ?? false} onChange={onShowValue} label="Number in the middle" />
      <CheckField checked={options.smooth !== false} onChange={onSmooth} label="Smooth changes (move the needle smoothly, calm the number)" />
    </PanelSection>
  );
}

const READOUT_PLACEMENTS: Option<ReadoutOptions["labelPlacement"]>[] = [
  { value: "left", label: "Left of the value" },
  { value: "top", label: "Above the value" },
];
const READOUT_SCREENS: Option<ReadoutOptions["screen"]>[] = [
  { value: "lcd", label: "LCD panel" },
  { value: "segment", label: "7-segment digits" },
  { value: "plain", label: "Plain text" },
];

function ReadoutFields({ options, onPatch }: { options: Partial<ReadoutOptions>; onPatch: DisplayPatch }) {
  const set = useDisplay<ReadoutOptions>(options, onPatch);
  const setLabel = useSetter(set, "label");
  const onLabel = useCallback((label: string | undefined) => setLabel(label ?? ""), [setLabel]);
  const onPlacement = useSetter(set, "labelPlacement");
  const onScreen = useSetter(set, "screen");
  const onDigits = useSetter(set, "digits");
  const onShowUnit = useSetter(set, "showUnit");
  const onSmooth = useSmooth(set);
  return (
    <PanelSection>
      <h3>Readout</h3>
      <Row label="Label">{(id) => <TextField id={id} value={options.label} onChange={onLabel} placeholder="e.g. ALT" maxLength={16} />}</Row>
      <Row label="Label at">{(id) => <SelectField id={id} value={options.labelPlacement ?? "left"} options={READOUT_PLACEMENTS} onChange={onPlacement} />}</Row>
      <Row label="Screen">{(id) => <SelectField id={id} value={options.screen ?? "lcd"} options={READOUT_SCREENS} onChange={onScreen} />}</Row>
      <Row label="Digits">{(id) => <NumberField id={id} value={options.digits} onChange={onDigits} min={1} max={12} integer placeholder="as needed" />}</Row>
      <CheckField checked={options.showUnit ?? false} onChange={onShowUnit} label="Show the unit" />
      <CheckField checked={options.smooth !== false} onChange={onSmooth} label="Smooth changes (update the digits at most 5 times a second)" />
    </PanelSection>
  );
}
