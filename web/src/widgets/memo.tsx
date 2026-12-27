import styled from "@emotion/styled";
import { evaluate } from "../layout/conditions";
import { MONO_FAMILY } from "../layout/fonts";
import { renderTemplate } from "../layout/template";
import type { Memo } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { LAMP_COLOR } from "./edgeLamp";
import { base, defineKind, type RendererProps, type Resolved } from "./kind";
import { fitPx, fitText, FLEX_ALIGN, FLEX_VALIGN } from "./parts";

export interface MemoLineShown {
  text: string;
  color: string;
}

interface MemoResolved extends Resolved {
  lines: MemoLineShown[];
}

/** The lines to show: those whose condition matches (or that have none), in order. */
export function memoLines(widget: Memo, ctx: ValueContext): MemoLineShown[] {
  return widget.lines
    .filter((line) => !line.when || evaluate(line.when, ctx))
    .map((line) => ({ text: renderTemplate(line.text, ctx), color: line.color ?? LAMP_COLOR }));
}

const Screen = styled.div`
  position: absolute;
  inset: 2px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: ${fitPx(2)};
  box-sizing: border-box;
  padding: ${fitPx(6)} ${fitPx(10)};
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--theme-frame) 60%, transparent);
  border-radius: 4px;
  background: #020403;
  /* Monospace, unless the widget has a font of its own (the layout's doesn't apply). */
  font-family: var(--widget-font, ${MONO_FAMILY});
  font-size: ${fitText(14)};
  line-height: 1.25;
  letter-spacing: 0.04em;

  /* Wrapped lines often don't all fit: placed by margins, which give way, so the end is cut and never the start. */
  &[data-wrap="true"] {
    justify-content: flex-start;
  }
  &[data-wrap="true"]:not([data-valign="top"]) > :first-of-type {
    margin-top: auto;
  }
  &[data-wrap="true"]:not([data-valign="bottom"]) > :last-of-type {
    margin-bottom: auto;
  }
`;

const Line = styled.div`
  max-width: 100%;
  overflow: hidden;
  white-space: pre;
  text-overflow: ellipsis;
  text-shadow: 0 0 4px color-mix(in srgb, currentColor 50%, transparent);

  [data-wrap="true"] > & {
    flex: none;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
`;

function MemoView({ widget, resolved }: RendererProps<Memo, MemoResolved>) {
  const align = widget.align ?? "left";
  const valign = widget.valign ?? "middle";
  const wrap = widget.wrap ?? false;
  return (
    <Screen data-wrap={wrap || undefined} data-valign={valign} style={{ alignItems: FLEX_ALIGN[align], justifyContent: wrap ? undefined : FLEX_VALIGN[valign], textAlign: align }}>
      {resolved.lines.map((line, i) => (
        <Line key={i} style={{ color: line.color }}>
          {line.text}
        </Line>
      ))}
    </Screen>
  );
}

/** Monospace lines on a black screen, each shown by its own condition (like an airliner's memo). */
export const memoKind = defineKind<Memo, MemoResolved>({
  kind: "memo",
  label: "Memo",
  hint: "Lines shown by condition",
  group: "readouts",
  square: false,
  text: "mono",
  size: { w: 2, h: 2 },
  required: { lines: [{ text: "" }] },
  create: () => ({ lines: [{ text: "MEMO" }] }),
  name: (w) => w.lines[0]?.text,
  resolve: (w, ctx, o) => ({ ...base("idle", o), lines: memoLines(w, ctx) }),
  Renderer: MemoView,
});
