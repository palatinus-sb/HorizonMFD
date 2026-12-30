import { themeRef } from "../../layout/theme";
import type { Shield } from "../../layout/types";
import { SEVERITY_DEFAULTS } from "../../widgets/indicator";
import { DEFAULT_RANGE } from "../../widgets/shield";
import { CheckField, Hint, NumberField, PanelSection, Row } from "../controls";
import { ColorRow, ValueSection } from "../fields";
import { IconField } from "../IconField";
import type { EditorProps, KindForm } from "./form";
import { ThresholdSection } from "./thresholds";

/** A face has no plate to fill: a warning is its worst. */
const SHIELD_LEVELS = ["caution", "warning"] as const;

function ShieldLook({ widget, theme, onPatch }: EditorProps<Shield>) {
  return (
    <>
      <PanelSection>
        <h3>Shield</h3>
        <Hint>Draws an arc for each face the ship&apos;s shields have, around a ship in the color of its hull.</Hint>
        <CheckField checked={widget.showLevel !== false} onChange={(on) => onPatch({ showLevel: on ? undefined : false }, "showLevel")} label="Shield numbers" />
        <CheckField checked={widget.showHull !== false} onChange={(on) => onPatch({ showHull: on ? undefined : false }, "showHull")} label="Hull" />
        <CheckField checked={widget.flashHits !== false} onChange={(on) => onPatch({ flashHits: on ? undefined : false }, "flashHits")} label="Flash when hit" />
      </PanelSection>
      <PanelSection>
        <h3>Colors</h3>
        <ColorRow label="Shields" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Info" defaultColor={themeRef("info")} />
        {widget.showHull !== false && <ColorRow label="Hull" value={widget.hullColor} onChange={(hullColor) => onPatch({ hullColor }, "hullColor")} theme={theme} defaultLabel="Available" defaultColor={themeRef("success")} />}
        <ColorRow label="Caution" value={widget.cautionColor} onChange={(cautionColor) => onPatch({ cautionColor }, "cautionColor")} theme={theme} defaultLabel="Processing" defaultColor={SEVERITY_DEFAULTS.caution} />
        <ColorRow label="Warning" value={widget.warningColor} onChange={(warningColor) => onPatch({ warningColor }, "warningColor")} theme={theme} defaultLabel="Not sent" defaultColor={SEVERITY_DEFAULTS.warning} />
      </PanelSection>
      <PanelSection>
        <h3>Icon</h3>
        <Hint>Inside the arcs, e.g. your own ship from above as an uploaded image, which keeps its own colors.</Hint>
        <IconField value={widget.icon} onChange={(icon) => onPatch({ icon }, "icon")} />
      </PanelSection>
    </>
  );
}

function ShieldData({ widget, ctx, theme, onPatch }: EditorProps<Shield>) {
  const range = widget.faceRange ?? DEFAULT_RANGE;
  const setRange = (patch: Partial<typeof range>, field: string) => {
    const next = { ...range, ...patch };
    onPatch({ faceRange: next.min === DEFAULT_RANGE.min && next.max === DEFAULT_RANGE.max ? undefined : next }, `faceRange.${field}`);
  };
  return (
    <>
      <PanelSection>
        <h3>Faces</h3>
        <Hint>The arcs read the list the game sends (vehicle › state.shields.faces). These are the values of an empty and a full face.</Hint>
        <Row label="Empty at">{(id) => <NumberField id={id} value={range.min} onChange={(min) => setRange({ min: min ?? 0 }, "min")} />}</Row>
        <Row label="Full at">{(id) => <NumberField id={id} value={range.max} onChange={(max) => setRange({ max: max ?? 1 }, "max")} />}</Row>
      </PanelSection>
      <ValueSection title="Overall number (ships with one face)" value={widget.level} onChange={(level, field) => onPatch({ level }, field)} ctx={ctx} theme={theme} emptyText="No overall number" />
      <ThresholdSection value={widget} onPatch={(patch, field) => onPatch(patch, field)} hint="% of the faces' range and of the hull: a face or the hull below these shows the caution or warning color." levels={SHIELD_LEVELS} belowOnly />
    </>
  );
}

export const shieldForm: KindForm<Shield> = { Look: ShieldLook, Data: ShieldData };
