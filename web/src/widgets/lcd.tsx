import styled from "@emotion/styled";
import type { CSSProperties } from "react";
import { evaluate } from "../layout/conditions";
import { renderTemplate } from "../layout/template";
import type { DataBinding, Lcd } from "../layout/types";
import { CheckField, Hint, NumberField, PanelSection, Row } from "../editor/controls";
import { AlignRow, ColorRow, ConditionSection, TemplateHint, TemplateRow, UnlitLookSection, ValueSection, type UnlitText } from "../editor/fields";
import { withPatch } from "../editor/ops";
import { base, defineKind, LAMP_STATES, lampLit, type EditorProps, type RendererProps, type Resolved } from "./kind";
import { boundValue } from "./value";
import { LCD_COLUMNS, LCD_MAX_COLUMNS, LCD_MIN_COLUMNS, lcdColumns, lcdJustified } from "./lcdText";

/** A field reference: a section and a path (its format is optional). */
function isBinding(b: unknown): boolean {
  const r = b as { section?: unknown; path?: unknown } | null;
  return typeof r === "object" && r !== null && typeof r.section === "string" && typeof r.path === "string";
}

/** The default backlight: the yellow-green of the common modules. */
export const LCD_BACKLIGHT = "#c8f03c";

interface LcdResolved extends Resolved {
  lit: boolean;
  /** The glass while the backlight is off, when set. */
  unlitColor?: string;
  lines: [string, string];
  /** Each line's value, filled in; "" for a plain line. */
  values: [string, string];
}

const Fit = styled.div`
  position: absolute;
  inset: 2px;
  display: grid;
  place-items: center;
  container-type: size;
`;

/*
 * Sized from the cell (container units): --cw is one character's width. The frame is the columns
 * plus padding wide (3 px + 0.5 cw a side, 0.12 cw between characters) and two rows plus padding
 * tall (3 px + 0.35 cw a side, 1.55 cw a row, 0.25 cw between), whichever fits.
 */
const Frame = styled.div`
  --cw: min(calc((100cqw - 6px) / (var(--columns) * 1.12 + 0.88)), calc((100cqh - 6px) / 4.05));
  --ink: color-mix(in srgb, var(--backlight) 6%, #050800);
  /* The gaps between a character's dots, drawn over it: a dot-matrix look that keeps strokes whole. */
  --dot-gap: color-mix(in srgb, var(--backlight) 55%, white);
  padding: 3px;
  border-radius: 3px;
  background: #0b0c0b;
  box-shadow: inset 0 0 0 1px #000;
`;

const Glass = styled.div`
  display: grid;
  gap: calc(var(--cw) * 0.25);
  padding: calc(var(--cw) * 0.35) calc(var(--cw) * 0.5);
  border-radius: 1px;
  background: linear-gradient(180deg, color-mix(in srgb, var(--backlight) 38%, #4a5040), color-mix(in srgb, var(--backlight) 30%, #3a3f32));
  box-shadow: inset 0 2px 6px rgb(0 0 0 / 0.6);
  transition: background 0.25s, box-shadow 0.25s;

  [data-lit="true"] > & {
    background: radial-gradient(130% 160% at 50% 50%, color-mix(in srgb, var(--backlight) 82%, white), var(--backlight) 70%, color-mix(in srgb, var(--backlight) 85%, black));
    box-shadow: inset 0 2px 6px rgb(0 0 0 / 0.35), 0 0 14px color-mix(in srgb, var(--backlight) 35%, transparent);
  }
  [data-negative="true"] > & {
    --ink: color-mix(in srgb, var(--backlight) 35%, #303a50);
    --dot-gap: rgb(0 0 0 / 0.5);
  }
  /* Backlight off in a color of its own: the glass in it, shaded like the lit glass. */
  [data-lit="false"][data-unlit-color="true"] > & {
    background: linear-gradient(180deg, var(--unlit-color), color-mix(in srgb, var(--unlit-color) 80%, black));
  }
  [data-negative="true"][data-lit="true"] > & {
    --ink: color-mix(in srgb, var(--backlight) 6%, white);
    --dot-gap: color-mix(in srgb, var(--backlight) 70%, #000a30);
    background: radial-gradient(130% 160% at 50% 50%, color-mix(in srgb, var(--backlight) 85%, #0a1a5a), color-mix(in srgb, var(--backlight) 55%, #000a30));
  }
`;

const Row2 = styled.div`
  display: flex;
  gap: calc(var(--cw) * 0.12);
`;

/**
 * One 5×8 dot character on its faint blank cell. The glyph is solid and the gaps between dots are
 * drawn over it thinly, so it reads at small sizes too (a dot mask cut the strokes apart).
 */
const Char = styled.span`
  position: relative;
  display: grid;
  place-items: center;
  width: var(--cw);
  height: calc(var(--cw) * 1.55);
  overflow: hidden;
  background: rgb(0 0 0 / 0.06);
  color: var(--ink);
  font: 700 calc(var(--cw) * 1.55) / 1 Consolas, "Cascadia Mono", ui-monospace, monospace;

  &::after {
    content: "";
    position: absolute;
    inset: 0;
    opacity: 0.35;
    background:
      linear-gradient(90deg, transparent 82%, var(--dot-gap) 82%) 0 0 / calc(var(--cw) / 5) 100%,
      linear-gradient(180deg, transparent 82%, var(--dot-gap) 82%) 0 0 / 100% calc(var(--cw) / 5);
    pointer-events: none;
  }
  [data-lit="false"] & {
    opacity: 0.85;
  }
  [data-negative="true"] & {
    background: rgb(255 255 255 / 0.05);
  }
  [data-negative="true"][data-lit="true"] & {
    text-shadow: 0 0 calc(var(--cw) * 0.15) color-mix(in srgb, var(--ink) 50%, transparent);
  }
`;

function LcdView({ widget, resolved }: RendererProps<Lcd, LcdResolved>) {
  const columns = lcdColumns(widget.columns);
  const align = widget.align ?? "left";
  const vars = { "--backlight": widget.backlight ?? LCD_BACKLIGHT, "--columns": columns, ...(resolved.unlitColor ? { "--unlit-color": resolved.unlitColor } : {}) } as CSSProperties;
  return (
    <Fit>
      <Frame style={vars} data-lit={resolved.lit} data-unlit-color={resolved.unlitColor !== undefined} data-negative={widget.negative ?? false}>
        <Glass>
          {resolved.lines.map((line, row) => (
            <Row2 key={row}>
              {lcdJustified(line, resolved.values[row], columns, align).map((ch, i) => (
                <Char key={i}>{ch}</Char>
              ))}
            </Row2>
          ))}
        </Glass>
      </Frame>
    </Fit>
  );
}

function LcdLook({ widget, ctx, theme, onPatch }: EditorProps<Lcd>) {
  const setLine = (index: 0 | 1) => (text: string | undefined) => {
    const lines: [string, string] = [...widget.lines];
    lines[index] = text ?? "";
    onPatch({ lines }, `lines.${index}`);
  };
  return (
    <PanelSection>
      <h3>Character LCD</h3>
      <TemplateRow label="Line 1" value={widget.lines[0]} onChange={setLine(0)} placeholder="e.g. GEAR" ctx={ctx} maxLength={40} />
      <TemplateRow label="Line 2" value={widget.lines[1]} onChange={setLine(1)} placeholder="e.g. QT" ctx={ctx} maxLength={40} />
      <TemplateHint />
      <Hint>A line with a value (Data tab) is justified: its text at the left, the value at the right edge. The text is cut first when both don't fit.</Hint>
      <AlignRow value={widget.align} fallback="left" onChange={(align) => onPatch({ align }, "align")} />
      <Hint>Alignment places the lines without a value.</Hint>
      <Row label="Columns">
        {(id) => <NumberField id={id} value={widget.columns} onChange={(columns) => onPatch({ columns }, "columns")} min={LCD_MIN_COLUMNS} max={LCD_MAX_COLUMNS} integer placeholder={String(LCD_COLUMNS)} />}
      </Row>
      <ColorRow label="Backlight" value={widget.backlight} onChange={(backlight) => onPatch({ backlight }, "backlight")} theme={theme} defaultLabel="Yellow-green" defaultColor={LCD_BACKLIGHT} />
      <CheckField checked={widget.negative ?? false} onChange={(on) => onPatch({ negative: on || undefined }, "negative")} label="Light characters on the backlight (blue modules)" />
    </PanelSection>
  );
}

type LcdUnlit = NonNullable<Lcd["unlit"]>;

/** The LCD with the backlight off (Look tab): the same lines unless made different, and the glass's color. */
function LcdUnlitSection({ widget, ctx, theme, onPatch }: EditorProps<Lcd>) {
  const unlit = widget.unlit;
  const set = (patch: Partial<LcdUnlit>, field: string) => {
    const next = withPatch(unlit ?? {}, patch);
    onPatch({ unlit: Object.keys(next).length > 0 ? next : undefined }, `unlit.${field}`);
  };
  const setLines = (lines: (string | undefined)[], field: string) => {
    const next: [string | null, string | null] = [lines[0] ?? null, lines[1] ?? null];
    set({ lines: next.some((l) => l !== null) ? next : undefined }, field);
  };
  const lineOf = (index: 0 | 1) => unlit?.lines?.[index] ?? undefined;
  const text = (index: 0 | 1): UnlitText => ({
    label: `Line ${index + 1}`,
    shared: widget.lines[index],
    value: lineOf(index),
    maxLength: 40,
    onChange: (value) => setLines(index === 0 ? [value, lineOf(1)] : [lineOf(0), value], `lines.${index}`),
  });
  return (
    <UnlitLookSection
      title="Backlight off look"
      hint="Shown while the Backlight on when condition (Data tab) doesn't match."
      texts={[text(0), text(1)]}
      onTexts={(lines) => setLines(lines, "lines")}
      color={unlit?.color}
      onColor={(color) => set({ color }, "color")}
      colorLabel="Glass"
      onReset={() => onPatch({ unlit: undefined }, "unlit")}
      defaultLabel="Dim backlight"
      defaultColor={widget.backlight ?? LCD_BACKLIGHT}
      ctx={ctx}
      theme={theme}
    />
  );
}

function LcdLookTab(props: EditorProps<Lcd>) {
  return (
    <>
      <LcdLook {...props} />
      <LcdUnlitSection {...props} />
    </>
  );
}

function LcdData({ widget, ctx, theme, onPatch }: EditorProps<Lcd>) {
  const setValue = (index: 0 | 1) => (value: DataBinding | undefined, field: string) => {
    const values: [DataBinding | null, DataBinding | null] = [...(widget.values ?? [null, null])];
    values[index] = value ?? null;
    onPatch({ values: values.some((v) => v !== null) ? values : undefined }, `values.${index}.${field}`);
  };
  return (
    <>
      <ValueSection title="Line 1 value" value={widget.values?.[0] ?? undefined} onChange={setValue(0)} ctx={ctx} theme={theme} emptyText="No value: a plain line" />
      <ValueSection title="Line 2 value" value={widget.values?.[1] ?? undefined} onChange={setValue(1)} ctx={ctx} theme={theme} emptyText="No value: a plain line" />
      <ConditionSection title="Backlight on when" value={widget.lit} onChange={(lit) => onPatch({ lit }, "lit")} ctx={ctx} emptyText="Always on. Choose a field to light it only when…" />
    </>
  );
}

/** A 2-line character LCD; the backlight can follow a condition. */
export const lcdKind = defineKind<Lcd, LcdResolved>({
  kind: "lcd",
  label: "Character LCD",
  hint: "Two lines of dot-matrix text",
  group: "readouts",
  square: false,
  size: { w: 2, h: 1 },
  required: { lines: ["", ""] },
  create: () => ({ lines: ["LINE 1", "LINE 2"] }),
  name: (w) => w.lines[0],
  resolve: (w, ctx, o) => {
    const lit = lampLit(() => (w.lit ? evaluate(w.lit, ctx) : true), o);
    const line = (index: 0 | 1) => (lit ? undefined : w.unlit?.lines?.[index]) ?? w.lines[index] ?? "";
    return {
      ...base(lit ? "active" : "idle", o),
      lit,
      unlitColor: w.unlit?.color,
      lines: [renderTemplate(line(0), ctx), renderTemplate(line(1), ctx)],
      values: [boundValue(w.values?.[0] ?? undefined, ctx)?.text ?? "", boundValue(w.values?.[1] ?? undefined, ctx)?.text ?? ""],
    };
  },
  states: LAMP_STATES,
  stateLabels: { idle: "Backlight off", active: "Backlight on" },
  Renderer: LcdView,
  LookEditor: LcdLookTab,
  DataEditor: LcdData,
  /** Hand-written `values`: anything but two fields (or nulls) is dropped. */
  upgrade: (raw) => {
    const v = raw.values;
    if (v === undefined || (Array.isArray(v) && v.length === 2 && v.every((b) => b === null || isBinding(b)))) return raw;
    const { values: _, ...rest } = raw;
    return rest;
  },
});
