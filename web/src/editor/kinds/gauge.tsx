import { themeRef } from "../../layout/theme";
import type { Gauge, GaugeCap } from "../../layout/types";
import { ColorRulesFields } from "../ColorRulesFields";
import { CheckField, Hint, NumberField, PanelSection, Row, SelectField, type Option } from "../controls";
import { ColorRow, SmoothField, TemplateRow, ValueSection } from "../fields";
import type { EditorProps, KindForm } from "./form";

const ORIENTATIONS: Option<Gauge["orientation"]>[] = [
  { value: "horizontal", label: "Horizontal" },
  { value: "vertical", label: "Vertical" },
];
const PATTERNS: Option<NonNullable<Gauge["pattern"]>>[] = [
  { value: "lines", label: "Lines" },
  { value: "checker", label: "Checker squares" },
  { value: "solid", label: "Solid" },
];
const SHOW_VALUE: Option<NonNullable<Gauge["showValue"]>>[] = [
  { value: "none", label: "No number" },
  { value: "inside", label: "On the track" },
  { value: "end", label: "After the track" },
  { value: "label", label: "On the label's line" },
];

const DEFAULT_CAPS = { startCap: { color: "#3dd68c", percent: 10 }, endCap: { color: "#f85149", percent: 15 } } as const;

interface CapProps {
  title: string;
  cap: GaugeCap | undefined;
  fallback: GaugeCap;
  theme?: Record<string, string>;
  onChange: (cap: GaugeCap | undefined) => void;
}

function CapSection({ title, cap, fallback, theme, onChange }: CapProps) {
  return (
    <PanelSection>
      <h3>{title}</h3>
      <CheckField checked={cap !== undefined} onChange={(on) => onChange(on ? { ...fallback } : undefined)} label="Use a colored cap" />
      {cap && (
        <>
          <ColorRow label="Color" value={cap.color} onChange={(color) => onChange({ ...cap, color: color ?? fallback.color })} theme={theme} defaultLabel="Default" defaultColor={fallback.color} />
          <Row label="Length (%)">{(id) => <NumberField id={id} value={cap.percent} onChange={(percent) => onChange({ ...cap, percent: percent ?? fallback.percent })} min={1} max={50} integer />}</Row>
        </>
      )}
    </PanelSection>
  );
}

function GaugeData({ widget, ctx, theme, onPatch }: EditorProps<Gauge>) {
  return (
    <>
      <ValueSection value={widget.value} onChange={(value, field) => onPatch({ value }, field)} ctx={ctx} theme={theme} ranged />
      <ColorRulesFields
        title="Body color by condition"
        hint="Checked in order: the first rule that matches colors the body, before the zones and the Body color (Look tab). The caps and texts keep theirs."
        rules={widget.colorWhen}
        newColor={themeRef("rejected")}
        ctx={ctx}
        theme={theme}
        onChange={(colorWhen, field) => onPatch({ colorWhen }, `colorWhen.${field}`)}
      />
    </>
  );
}

/** The number's place as the editor offers it: a vertical gauge shows "On the label's line" at the end. */
function showValueChoice(widget: Gauge): NonNullable<Gauge["showValue"]> {
  const chosen = widget.showValue ?? "none";
  return chosen === "label" && widget.orientation === "vertical" ? "end" : chosen;
}

function GaugeLook({ widget, ctx, theme, onPatch }: EditorProps<Gauge>) {
  return (
    <>
      <PanelSection>
        <h3>Gauge</h3>
        <TemplateRow label="Label" value={widget.label} onChange={(label) => onPatch({ label }, "label")} placeholder="e.g. FUEL" ctx={ctx} binding={widget.value} />
        <Row label="Direction">{(id) => <SelectField id={id} value={widget.orientation} options={ORIENTATIONS} onChange={(orientation) => onPatch({ orientation }, "orientation")} />}</Row>
        <Row label="Pattern">{(id) => <SelectField id={id} value={widget.pattern ?? "lines"} options={PATTERNS} onChange={(pattern) => onPatch({ pattern }, "pattern")} />}</Row>
        <CheckField checked={widget.marker ?? false} onChange={(on) => onPatch({ marker: on || undefined }, "marker")} label="Line at the value" />
        <Row label="Number">{(id) => <SelectField id={id} value={showValueChoice(widget)} options={widget.orientation === "vertical" ? SHOW_VALUE.filter((o) => o.value !== "label") : SHOW_VALUE} onChange={(showValue) => onPatch({ showValue: showValue === "none" ? undefined : showValue }, "showValue")} />}</Row>
        <CheckField checked={widget.reverse ?? false} onChange={(on) => onPatch({ reverse: on || undefined }, "reverse")} label="Fill from the other end" />
        <SmoothField value={widget.smooth} onChange={(smooth) => onPatch({ smooth }, "smooth")} label="Smooth changes (glide between values, calm the number)" />
        <ColorRow label="Body" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Active" defaultColor={themeRef("active")} />
        <Hint>Color rules and zones (Data tab) color the body while they apply.</Hint>
      </PanelSection>
      <CapSection title="Start cap (where the fill begins)" cap={widget.startCap} fallback={DEFAULT_CAPS.startCap} theme={theme} onChange={(startCap) => onPatch({ startCap }, "startCap")} />
      <CapSection title="End cap" cap={widget.endCap} fallback={DEFAULT_CAPS.endCap} theme={theme} onChange={(endCap) => onPatch({ endCap }, "endCap")} />
    </>
  );
}

export const gaugeForm: KindForm<Gauge> = { Look: GaugeLook, Data: GaugeData };
