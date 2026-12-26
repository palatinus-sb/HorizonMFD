import { themeRef } from "../../layout/theme";
import type { Shield, ValueRef } from "../../layout/types";
import { SEVERITY_DEFAULTS } from "../../widgets/indicator";
import { DEFAULT_RANGE, defaultFace, FACE_NAMES, facesFor } from "../../widgets/shield";
import { CheckField, Hint, Inline, NumberField, PanelButton, PanelSection, Row, SelectField, type Option } from "../controls";
import { ColorRow, ValueSection } from "../fields";
import { IconField } from "../IconField";
import { ValueRefField } from "../ValueRefField";
import type { EditorProps, KindForm } from "./form";
import { ThresholdSection } from "./thresholds";

/** A face has no plate to fill: a warning is its worst. */
const SHIELD_LEVELS = ["caution", "warning"] as const;

const FACINGS: Option<"1" | "2" | "4">[] = [
  { value: "1", label: "One (all round)" },
  { value: "2", label: "Two (front, back)" },
  { value: "4", label: "Four (front, back, left, right)" },
];

function ShieldLook({ widget, theme, onPatch }: EditorProps<Shield>) {
  const onFacings = (value: "1" | "2" | "4") => {
    const facings = Number(value) as Shield["facings"];
    onPatch({ facings, faces: facesFor(widget.faces, facings) }, "facings");
  };
  return (
    <>
      <PanelSection>
        <h3>Shield</h3>
        <Row label="Facings">{(id) => <SelectField id={id} value={String(widget.facings) as "1" | "2" | "4"} options={FACINGS} onChange={onFacings} />}</Row>
        <CheckField checked={widget.showLevel !== false} onChange={(on) => onPatch({ showLevel: on ? undefined : false }, "showLevel")} label="Overall number under the ship" />
      </PanelSection>
      <PanelSection>
        <h3>Colors</h3>
        <ColorRow label="Strong" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Standby" defaultColor={themeRef("standby")} />
        <ColorRow label="Caution" value={widget.cautionColor} onChange={(cautionColor) => onPatch({ cautionColor }, "cautionColor")} theme={theme} defaultLabel="Processing" defaultColor={SEVERITY_DEFAULTS.caution} />
        <ColorRow label="Warning" value={widget.warningColor} onChange={(warningColor) => onPatch({ warningColor }, "warningColor")} theme={theme} defaultLabel="Not sent" defaultColor={SEVERITY_DEFAULTS.warning} />
      </PanelSection>
      <PanelSection>
        <h3>Icon</h3>
        <Hint>Inside the arcs, e.g. your own ship from above as an uploaded image.</Hint>
        <IconField value={widget.icon} onChange={(icon) => onPatch({ icon }, "icon")} />
      </PanelSection>
    </>
  );
}

function ShieldData({ widget, ctx, theme, onPatch }: EditorProps<Shield>) {
  const range = widget.faceRange ?? DEFAULT_RANGE;
  const setFace = (index: number, ref: ValueRef | undefined) => {
    const faces = Array.from({ length: widget.facings }, (_, i) => {
      if (i === index) return ref ?? null;
      const face = widget.faces?.[i];
      return face === undefined ? defaultFace(i) : face;
    });
    onPatch({ faces }, `faces.${index}`);
  };
  const resetFaces = () => onPatch({ faces: undefined }, "faces");
  const setRange = (patch: Partial<typeof range>, field: string) => {
    const next = { ...range, ...patch };
    onPatch({ faceRange: next.min === DEFAULT_RANGE.min && next.max === DEFAULT_RANGE.max ? undefined : next }, `faceRange.${field}`);
  };
  return (
    <>
      <PanelSection>
        <h3>Facings</h3>
        <Hint>The field each arc reads. The game sends the faces as a list (vehicle › state.shields.faces); check their order on the debug page and change a facing's field here if it doesn't match.</Hint>
        {FACE_NAMES[widget.facings].map((name, i) => {
          const face = widget.faces?.[i];
          return (
            <Row key={name} label={name}>
              {() => <ValueRefField value={face === null ? undefined : (face ?? defaultFace(i))} onChange={(ref) => setFace(i, ref)} sections={ctx.sections} emptyText="No field" />}
            </Row>
          );
        })}
        {widget.faces && (
          <Inline>
            <PanelButton type="button" onClick={resetFaces}>
              Use the default fields (faces 0, 1, …)
            </PanelButton>
          </Inline>
        )}
        <Row label="Empty at">{(id) => <NumberField id={id} value={range.min} onChange={(min) => setRange({ min: min ?? 0 }, "min")} />}</Row>
        <Row label="Full at">{(id) => <NumberField id={id} value={range.max} onChange={(max) => setRange({ max: max ?? 1 }, "max")} />}</Row>
      </PanelSection>
      <ValueSection title="Overall number" value={widget.level} onChange={(level, field) => onPatch({ level }, field)} ctx={ctx} theme={theme} emptyText="No overall number" />
      <ThresholdSection value={widget} onPatch={(patch, field) => onPatch(patch, field)} hint="% of the facings' range: a face below these shows the caution or warning color." levels={SHIELD_LEVELS} belowOnly />
    </>
  );
}

export const shieldForm: KindForm<Shield> = { Look: ShieldLook, Data: ShieldData };
