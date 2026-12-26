import type { Label } from "../../layout/types";
import { CheckField, Hint, PanelSection, Row, SelectField, type Option } from "../controls";
import { AlignRow, ColorRow, TemplateHint, TemplateRow, VAlignRow, ValueSection } from "../fields";
import type { EditorProps, KindForm } from "./form";

const SIZES: Option<NonNullable<Label["size"]>>[] = [
  { value: "s", label: "Small" },
  { value: "m", label: "Medium" },
  { value: "l", label: "Large" },
  { value: "xl", label: "Extra large" },
];

function LabelLook({ widget, ctx, theme, onPatch }: EditorProps<Label>) {
  return (
    <PanelSection>
      <h3>Label</h3>
      {widget.source ? (
        <Hint>Shows the value chosen in the Data tab. Remove it there to show a text instead.</Hint>
      ) : (
        <>
          <TemplateRow label="Text" value={widget.text} onChange={(text) => onPatch({ text: text ?? "" }, "text")} placeholder="e.g. FLIGHT" ctx={ctx} />
          <TemplateHint />
        </>
      )}
      <AlignRow value={widget.align} fallback="center" onChange={(align) => onPatch({ align }, "align")} />
      <VAlignRow value={widget.valign} fallback="middle" onChange={(valign) => onPatch({ valign }, "valign")} />
      <Row label="Size">{(id) => <SelectField id={id} value={widget.size ?? "m"} options={SIZES} onChange={(size) => onPatch({ size: size === "m" ? undefined : size }, "size")} />}</Row>
      <CheckField checked={widget.wrap ?? false} onChange={(on) => onPatch({ wrap: on || undefined }, "wrap")} label="Wrap text (onto more lines)" />
      <CheckField checked={widget.fit ?? false} onChange={(on) => onPatch({ fit: on || undefined }, "fit")} label="Shrink to fit (smaller text when it would not fit)" />
      <ColorRow label="Color" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Text" defaultColor="var(--theme-text)" />
    </PanelSection>
  );
}

function LabelData({ widget, ctx, theme, onPatch }: EditorProps<Label>) {
  return <ValueSection value={widget.source} onChange={(source, field) => onPatch({ source }, field)} ctx={ctx} theme={theme} emptyText="No value: shows the text from the Look tab" />;
}

export const labelForm: KindForm<Label> = { Look: LabelLook, Data: LabelData };
