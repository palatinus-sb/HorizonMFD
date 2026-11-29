import styled from "@emotion/styled";
import { evaluate } from "../layout/conditions";
import { MONO_FAMILY } from "../layout/fonts";
import { renderTemplate } from "../layout/template";
import type { Memo } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { Hint, PanelSection } from "../editor/controls";
import { MemoLinesFields } from "../editor/MemoLinesFields";
import { LAMP_COLOR } from "./edgeLamp";
import { base, defineKind, type EditorProps, type Resolved } from "./kind";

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
  gap: 2px;
  box-sizing: border-box;
  padding: 6px 10px;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--theme-frame) 60%, transparent);
  border-radius: 4px;
  background: #020403;
  /* Monospace, unless the widget has a font of its own (the layout's doesn't apply). */
  font-family: var(--widget-font, ${MONO_FAMILY});
  font-size: calc(14px * var(--text-scale, 1));
  line-height: 1.25;
  letter-spacing: 0.04em;
`;

const Line = styled.div`
  overflow: hidden;
  white-space: pre;
  text-overflow: ellipsis;
  text-shadow: 0 0 4px color-mix(in srgb, currentColor 50%, transparent);
`;

function MemoEditor({ widget, ctx, theme, onPatch }: EditorProps<Memo>) {
  return (
    <>
      <PanelSection>
        <h3>Memo lines</h3>
        <Hint>Each line shows while its own condition matches; lines without one always show. Lines that don't show take no space.</Hint>
      </PanelSection>
      <MemoLinesFields lines={widget.lines} defaultColor={LAMP_COLOR} ctx={ctx} theme={theme} onChange={(lines, field) => onPatch({ lines }, `lines.${field}`)} />
    </>
  );
}

/** Monospace lines on a black screen, each shown by its own condition (like an airliner's memo). */
export const memoKind = defineKind<Memo, MemoResolved>({
  kind: "memo",
  label: "Memo",
  hint: "Lines shown by condition",
  group: "readouts",
  text: "mono",
  size: { w: 2, h: 2 },
  create: () => ({ lines: [{ text: "MEMO" }] }),
  name: (w) => w.lines[0]?.text,
  resolve: (w, ctx, o) => ({ ...base("idle", o), lines: memoLines(w, ctx) }),
  Renderer: ({ resolved }) => (
    <Screen>
      {resolved.lines.map((line, i) => (
        <Line key={i} style={{ color: line.color }}>
          {line.text}
        </Line>
      ))}
    </Screen>
  ),
  Editor: MemoEditor,
});
