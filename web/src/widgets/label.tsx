import styled from "@emotion/styled";
import { useState } from "react";
import { renderTemplate } from "../layout/template";
import type { Label, TextAlign, VerticalAlign } from "../layout/types";
import { AlignRow, ColorRow, TemplateHint, TemplateRow, VAlignRow, ValueSection } from "../editor/fields";
import { PanelSection, Row, SelectField, type Option } from "../editor/controls";
import { base, defineKind, type EditorProps, type RendererProps, type Resolved } from "./kind";
import { boundValue } from "./value";

// One line of text: fixed (with `{field}` placeholders) or a value from telemetry, written with
// the value's format (decimals, unit, labels for the choices).

type Size = NonNullable<Label["size"]>;
type Mode = "text" | "value";

const FONT_SIZES: Record<Size, number> = { s: 12, m: 15, l: 20, xl: 28 };

const SIZES: Option<Size>[] = [
  { value: "s", label: "Small" },
  { value: "m", label: "Medium" },
  { value: "l", label: "Large" },
  { value: "xl", label: "Extra large" },
];

const MODES: Option<Mode>[] = [
  { value: "text", label: "Text" },
  { value: "value", label: "A value" },
];

const JUSTIFY: Record<TextAlign, string> = { left: "flex-start", center: "center", right: "flex-end" };
const ITEMS: Record<VerticalAlign, string> = { top: "flex-start", middle: "center", bottom: "flex-end" };

const Line = styled.div`
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  box-sizing: border-box;
  padding: 4px 8px;
  overflow: hidden;
`;

const Text = styled.span`
  min-width: 0;
  overflow: hidden;
  color: var(--widget-color, var(--theme-text));
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

interface LabelResolved extends Resolved {
  text: string;
}

function LabelView({ widget, resolved }: RendererProps<Label, LabelResolved>) {
  const align = widget.align ?? "center";
  return (
    <Line style={{ justifyContent: JUSTIFY[align], alignItems: ITEMS[widget.valign ?? "middle"] }}>
      <Text style={{ fontSize: `calc(${FONT_SIZES[widget.size ?? "m"]}px * var(--text-scale, 1))`, textAlign: align }} title={resolved.text}>
        {resolved.text}
      </Text>
    </Line>
  );
}

function LabelEditor({ widget, ctx, theme, onPatch }: EditorProps<Label>) {
  // A value field may be chosen after switching, so the choice is kept here until then.
  const [mode, setMode] = useState<Mode>(widget.source ? "value" : "text");
  const onMode = (next: Mode) => {
    setMode(next);
    if (next === "text") onPatch({ source: undefined }, "source");
  };
  return (
    <>
      <PanelSection>
        <h3>Label</h3>
        <Row label="Shows">{(id) => <SelectField id={id} value={mode} options={MODES} onChange={onMode} />}</Row>
        {mode === "text" && (
          <>
            <TemplateRow label="Text" value={widget.text} onChange={(text) => onPatch({ text: text ?? "" }, "text")} placeholder="e.g. FLIGHT" ctx={ctx} />
            <TemplateHint />
          </>
        )}
        <AlignRow value={widget.align} fallback="center" onChange={(align) => onPatch({ align }, "align")} />
        <VAlignRow value={widget.valign} fallback="middle" onChange={(valign) => onPatch({ valign }, "valign")} />
        <Row label="Size">{(id) => <SelectField id={id} value={widget.size ?? "m"} options={SIZES} onChange={(size) => onPatch({ size: size === "m" ? undefined : size }, "size")} />}</Row>
        <ColorRow label="Color" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Text" defaultColor="var(--theme-text)" />
      </PanelSection>
      {mode === "value" && <ValueSection value={widget.source} onChange={(source, field) => onPatch({ source }, field)} ctx={ctx} theme={theme} emptyText="Choose the field to show" />}
    </>
  );
}

/** One line of text, fixed or from a value. */
export const labelKind = defineKind<Label, LabelResolved>({
  kind: "label",
  label: "Label",
  hint: "One line of text, or a value",
  group: "readouts",
  text: "sans",
  size: { w: 2, h: 1 },
  create: () => ({ text: "LABEL" }),
  name: (w) => w.text || w.source?.path,
  resolve: (w, ctx, o) => ({
    ...base("idle", o, { color: w.color }),
    text: w.source ? (boundValue(w.source, ctx)?.text ?? "") : renderTemplate(w.text, ctx),
  }),
  Renderer: LabelView,
  Editor: LabelEditor,
});
