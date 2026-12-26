import styled from "@emotion/styled";
import { renderTemplate } from "../layout/template";
import type { Label } from "../layout/types";
import { base, defineKind, type RendererProps, type Resolved } from "./kind";
import { fitPx, fitText, FLEX_ALIGN, FLEX_VALIGN } from "./parts";
import { useFitText } from "./useFitText";
import { boundValue } from "./value";

// A text: fixed (with `{field}` placeholders) or a value from telemetry, written with
// the value's format (decimals, unit, labels for the choices).

type Size = NonNullable<Label["size"]>;

const FONT_SIZES: Record<Size, number> = { s: 12, m: 15, l: 20, xl: 28 };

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
});
