import styled from "@emotion/styled";
import { renderTemplate } from "../layout/template";
import type { Label } from "../layout/types";
import { AlignRow, ColorRow, TemplateHint, TemplateRow, VAlignRow, ValueSection } from "../editor/fields";
import { CheckField, Hint, PanelSection, Row, SelectField, type Option } from "../editor/controls";
import { base, defineKind, type EditorProps, type RendererProps, type Resolved } from "./kind";
import { fitPx, fitText, FLEX_ALIGN, FLEX_VALIGN } from "./parts";
import { useFitText } from "./useFitText";
import { boundValue } from "./value";

// A text: fixed (with `{field}` placeholders) or a value from telemetry, written with
// the value's format (decimals, unit, labels for the choices).

type Size = NonNullable<Label["size"]>;

const FONT_SIZES: Record<Size, number> = { s: 12, m: 15, l: 20, xl: 28 };

const SIZES: Option<Size>[] = [
  { value: "s", label: "Small" },
  { value: "m", label: "Medium" },
  { value: "l", label: "Large" },
  { value: "xl", label: "Extra large" },
];

const Line = styled.div`
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  box-sizing: border-box;
  padding: ${fitPx(4)} ${fitPx(8)};
  overflow: hidden;
`;

/** One line cut short with an ellipsis, or with `data-wrap` as many lines as it takes (clipped at the cell). */
const Text = styled.span`
  min-width: 0;
  max-height: 100%;
  overflow: hidden;
  color: var(--widget-color, var(--theme-text));
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
  text-overflow: ellipsis;

  &[data-wrap="true"] {
    white-space: pre-line;
    overflow-wrap: anywhere;
    text-overflow: clip;
  }
`;

interface LabelResolved extends Resolved {
  text: string;
}

function LabelView({ widget, resolved }: RendererProps<Label, LabelResolved>) {
  const align = widget.align ?? "center";
  const size = widget.size ?? "m";
  const wrap = widget.wrap ?? false;
  const fit = widget.fit ?? false;
  // Shrunk (useFitText, --fit-scale) until it fits; measured again when anything that sizes it changes.
  const { boxRef, textRef } = useFitText<HTMLDivElement, HTMLSpanElement>(fit, `${resolved.text}|${size}|${wrap}|${widget.font?.family ?? ""}|${widget.font?.size ?? ""}`);
  return (
    <Line ref={boxRef} style={{ justifyContent: FLEX_ALIGN[align], alignItems: FLEX_VALIGN[widget.valign ?? "middle"] }}>
      <Text ref={textRef} data-wrap={wrap || undefined} style={{ fontSize: `calc(${fitText(FONT_SIZES[size])} * var(--fit-scale, 1))`, textAlign: align }} title={resolved.text}>
        {resolved.text}
      </Text>
    </Line>
  );
}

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

/** A text, fixed or from a value: one line, or wrapped; shrunk to fit if asked. */
export const labelKind = defineKind<Label, LabelResolved>({
  kind: "label",
  label: "Label",
  hint: "Text, or a value",
  group: "readouts",
  square: false,
  text: "sans",
  size: { w: 2, h: 1 },
  required: { text: "" },
  create: () => ({ text: "LABEL" }),
  name: (w) => w.text || w.source?.path,
  resolve: (w, ctx, o) => ({
    ...base("idle", o, { color: w.color }),
    text: w.source ? (boundValue(w.source, ctx)?.text ?? "") : renderTemplate(w.text, ctx),
  }),
  Renderer: LabelView,
  LookEditor: LabelLook,
  DataEditor: LabelData,
});
