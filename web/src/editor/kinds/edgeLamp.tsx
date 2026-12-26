import { themeRef } from "../../layout/theme";
import type { EdgeLamp, EdgeSide } from "../../layout/types";
import { CELL_LENGTH, DEFAULT_WIDTH, LAMP_COLOR } from "../../widgets/edgeLamp";
import { NumberField, PanelSection, Row, SelectField, type Option } from "../controls";
import { ColorRow, TemplateHint, TemplateRow } from "../fields";
import type { EditorProps, KindForm } from "./form";
import { LampUnlitSection, LitSection } from "./lamp";

const SIDES: Option<EdgeSide>[] = [
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
];

type LengthMode = "cell" | "content" | "custom";

const LENGTHS: Option<LengthMode>[] = [
  { value: "cell", label: "Follow the cell" },
  { value: "content", label: "Follow the text" },
  { value: "custom", label: "Percent of the side" },
];

function EdgeSection({ widget, onPatch }: Pick<EditorProps<EdgeLamp>, "widget" | "onPatch">) {
  const mode: LengthMode = widget.edgeLength === undefined ? "cell" : widget.edgeLength === "content" ? "content" : "custom";
  const onSide = (edge: EdgeSide) => onPatch({ edge: edge === "left" ? undefined : edge }, "edge");
  const onMode = (next: LengthMode) => onPatch({ edgeLength: next === "cell" ? undefined : next === "content" ? "content" : CELL_LENGTH }, "edgeLength");
  const onPercent = (n: number | undefined) => onPatch({ edgeLength: n ?? CELL_LENGTH }, "edgeLength");
  const onWidth = (n: number | undefined) => onPatch({ edgeWidth: n === DEFAULT_WIDTH ? undefined : n }, "edgeWidth");
  return (
    <PanelSection>
      <h3>Bar</h3>
      <Row label="Side">{(id) => <SelectField id={id} value={widget.edge ?? "left"} options={SIDES} onChange={onSide} />}</Row>
      <Row label="Length">{(id) => <SelectField id={id} value={mode} options={LENGTHS} onChange={onMode} />}</Row>
      {typeof widget.edgeLength === "number" && <Row label="Percent">{(id) => <NumberField id={id} value={widget.edgeLength as number} onChange={onPercent} min={5} max={100} integer />}</Row>}
      <Row label="Thickness">{(id) => <NumberField id={id} value={widget.edgeWidth} onChange={onWidth} min={1} max={16} integer placeholder={`${DEFAULT_WIDTH} px`} />}</Row>
    </PanelSection>
  );
}

function EdgeLampLook({ widget, ctx, theme, onPatch }: EditorProps<EdgeLamp>) {
  return (
    <>
      <PanelSection>
        <h3>Edge lamp</h3>
        <TemplateRow label="Label" value={widget.label} onChange={(label) => onPatch({ label: label ?? "" }, "label")} placeholder="e.g. GEAR" ctx={ctx} />
        <TemplateRow label="Second line" value={widget.sublabel} onChange={(sublabel) => onPatch({ sublabel }, "sublabel")} placeholder="e.g. DOWN" ctx={ctx} />
        <TemplateHint />
        <ColorRow label="Lit color" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Active" defaultColor={LAMP_COLOR} />
      </PanelSection>
      <LampUnlitSection widget={widget} onPatch={onPatch} ctx={ctx} theme={theme} defaultLabel="Group frames" defaultColor={themeRef("frame")} />
      <EdgeSection widget={widget} onPatch={onPatch} />
    </>
  );
}

function EdgeLampData({ widget, ctx, onPatch }: EditorProps<EdgeLamp>) {
  return <LitSection value={widget.lit} onChange={(lit) => onPatch({ lit }, "lit")} ctx={ctx} />;
}

export const edgeLampForm: KindForm<EdgeLamp> = { Look: EdgeLampLook, Data: EdgeLampData };
