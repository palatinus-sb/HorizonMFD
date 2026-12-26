import { iconGlyph } from "../../layout/icons";
import { themeRef } from "../../layout/theme";
import type { DataBinding, Vital, VitalIndicator } from "../../layout/types";
import { hasLevel } from "../../widgets/glyphs";
import { SEVERITY_DEFAULTS } from "../../widgets/indicator";
import { indicatorOf } from "../../widgets/vital";
import { CheckField, Hint, PanelSection, Row, SelectField, type Option } from "../controls";
import { ColorRow, TemplateRow, ValueSection } from "../fields";
import { IconField } from "../IconField";
import { fieldAt } from "../schema";
import { useSchema } from "../useServerData";
import type { EditorProps, KindForm } from "./form";
import { ThresholdSection } from "./thresholds";

/** Whether the value is a yes/no field, which has no range. */
function useIsBoolean(value: DataBinding | undefined): boolean {
  const { data: schema } = useSchema();
  return value !== undefined && schema !== null && fieldAt(schema, value.section, value.path)?.kind === "boolean";
}

type IndicatorChoice = VitalIndicator | "none";

const INDICATORS: Option<IndicatorChoice>[] = [
  { value: "none", label: "None" },
  { value: "arc", label: "Semi-circle (gauge)" },
  { value: "circle", label: "Full circle" },
  { value: "bar", label: "Bar on the right" },
  { value: "glyph", label: "Thermometer in the icon" },
];

function VitalLook({ widget, ctx, theme, onPatch }: EditorProps<Vital>) {
  // The icon's own gauge only for icons that have one (the thermometers).
  const options = hasLevel(iconGlyph(widget.icon)) ? INDICATORS : INDICATORS.filter((o) => o.value !== "glyph");
  const isBoolean = useIsBoolean(widget.value);
  const onIndicator = (choice: IndicatorChoice) => {
    const indicator = choice === "none" ? undefined : choice;
    // It needs a range to fill: a number without one gets the range the Data tab shows for it.
    const { value } = widget;
    onPatch(indicator && value && !value.range && !isBoolean ? { indicator, value: { ...value, range: { min: 0, max: 100 } } } : { indicator }, "indicator");
  };
  return (
    <>
      <PanelSection>
        <h3>Vital</h3>
        <Row label="Indicator">{(id) => <SelectField id={id} value={indicatorOf(widget) ?? "none"} options={options} onChange={onIndicator} />}</Row>
        <Hint>{isBoolean ? "A yes/no value has no range, so no indicator shows." : "Shows where the value sits in its range (Data tab)."}</Hint>
        <CheckField checked={widget.valueInside ?? false} onChange={(on) => onPatch({ valueInside: on || undefined }, "valueInside")} label="Value inside the icon (e.g. a badge's number)" />
        <TemplateRow label="Value line" value={widget.label} onChange={(label) => onPatch({ label }, "label")} placeholder="{value}" ctx={ctx} binding={widget.value} />
        <TemplateRow label="Second line" value={widget.sublabel} onChange={(sublabel) => onPatch({ sublabel }, "sublabel")} placeholder="optional, e.g. HEALTH" ctx={ctx} binding={widget.value} />
        <CheckField checked={widget.showSublabel !== false} onChange={(on) => onPatch({ showSublabel: on ? undefined : false }, "showSublabel")} label="Show the second line" />
        <CheckField checked={widget.plate ?? false} onChange={(on) => onPatch({ plate: on || undefined }, "plate")} label="Background plate" />
        <Hint>Critical fills the tile red either way.</Hint>
      </PanelSection>
      <PanelSection>
        <h3>Colors</h3>
        <ColorRow label="Normal" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Text" defaultColor={themeRef("text")} />
        <ColorRow label="Caution" value={widget.cautionColor} onChange={(cautionColor) => onPatch({ cautionColor }, "cautionColor")} theme={theme} defaultLabel="Processing" defaultColor={SEVERITY_DEFAULTS.caution} />
        <ColorRow label="Warning" value={widget.warningColor} onChange={(warningColor) => onPatch({ warningColor }, "warningColor")} theme={theme} defaultLabel="Not sent" defaultColor={SEVERITY_DEFAULTS.warning} />
        <ColorRow label="Critical fill" value={widget.criticalColor} onChange={(criticalColor) => onPatch({ criticalColor }, "criticalColor")} theme={theme} defaultLabel="Warning color" defaultColor={widget.warningColor ?? SEVERITY_DEFAULTS.warning} />
      </PanelSection>
      <PanelSection>
        <h3>Icon</h3>
        <IconField value={widget.icon} onChange={(icon) => onPatch({ icon }, "icon")} />
      </PanelSection>
    </>
  );
}

function VitalData({ widget, ctx, theme, onPatch }: EditorProps<Vital>) {
  const isBoolean = useIsBoolean(widget.value);
  const hint = isBoolean
    ? "This field is yes or no: yes counts as 1 and no as 0, so “Warning below 1” warns on no and “Warning above 0” on yes."
    : "In the game's units, before scale (like the range). The worst level is checked first; empty limits are off.";
  return (
    <>
      <ValueSection value={widget.value} onChange={(value, field) => onPatch({ value }, field)} ctx={ctx} theme={theme} ranged booleans zoned={false} />
      <ThresholdSection value={widget} onPatch={(patch, field) => onPatch(patch, field)} hint={hint} />
    </>
  );
}

export const vitalForm: KindForm<Vital> = { Look: VitalLook, Data: VitalData };
