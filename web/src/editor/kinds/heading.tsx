import { themeRef } from "../../layout/theme";
import type { Heading } from "../../layout/types";
import { DEFAULT_HEADING, DEFAULT_MARKER, DEFAULT_SPAN } from "../../widgets/heading";
import { PanelSection, Row, SelectField, type Option } from "../controls";
import { ColorRow, ValueSection } from "../fields";
import type { EditorProps, KindForm } from "./form";

const LOOKS: Option<NonNullable<Heading["look"]>>[] = [
  { value: "above", label: "Number above the strip" },
  { value: "inline", label: "Number on the strip" },
  { value: "strip", label: "Strip only" },
];

const SPANS = [60, 90, 120, 180];

function HeadingLook({ widget, theme, onPatch }: EditorProps<Heading>) {
  const span = widget.span ?? DEFAULT_SPAN;
  // A hand-written one stays in the list while it's chosen.
  const spans: Option<string>[] = [...new Set([...SPANS, span])].sort((a, b) => a - b).map((s) => ({ value: String(s), label: `${s}°${s > 90 ? " (letters only)" : ""}` }));
  const onSpan = (value: string) => onPatch({ span: Number(value) === DEFAULT_SPAN ? undefined : Number(value) }, "span");
  return (
    <>
      <PanelSection>
        <h3>Heading</h3>
        <Row label="Style">{(id) => <SelectField id={id} value={widget.look ?? "above"} options={LOOKS} onChange={(look) => onPatch({ look: look === "above" ? undefined : look }, "look")} />}</Row>
        <Row label="Shows">{(id) => <SelectField id={id} value={String(span)} options={spans} onChange={onSpan} />}</Row>
      </PanelSection>
      <PanelSection>
        <h3>Colors</h3>
        <ColorRow label="Strip" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Standby" defaultColor={themeRef("standby")} />
        <ColorRow label="Marker" value={widget.markerColor} onChange={(markerColor) => onPatch({ markerColor }, "markerColor")} theme={theme} defaultLabel="Active" defaultColor={DEFAULT_MARKER} />
      </PanelSection>
    </>
  );
}

function HeadingData({ widget, ctx, theme, onPatch }: EditorProps<Heading>) {
  return <ValueSection title="Heading (degrees)" value={widget.value ?? DEFAULT_HEADING} onChange={(value, field) => onPatch({ value }, field)} ctx={ctx} theme={theme} />;
}

export const headingForm: KindForm<Heading> = { Look: HeadingLook, Data: HeadingData };
