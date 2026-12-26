import styled from "@emotion/styled";
import type { ChangeEvent, MouseEvent } from "react";
import type { DataBinding, ValueFormat, ValueRef, Zone } from "../../layout/types";
import type { ValueContext } from "../../layout/values";
import { ColorField } from "../ColorField";
import { CheckField, Hint, Inline, Input, NumberField, PanelButton, PanelSection, Row, TextField } from "../controls";
import { removeAt, replaceAt } from "../listOps";
import { withPatch } from "../ops";
import { fieldAt, type FieldNode, type ValueKind } from "../schema";
import { useSchema } from "../useServerData";
import { ValueRefField } from "../ValueRefField";

const ZoneRow = styled.div`
  display: grid;
  grid-template-columns: 64px 64px minmax(0, 1fr) auto;
  gap: 4px;
  align-items: start;
`;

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
