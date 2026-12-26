import type { DataBinding, Lcd } from "../../layout/types";
import { LCD_BACKLIGHT } from "../../widgets/lcd";
import { LCD_COLUMNS, LCD_MAX_COLUMNS, LCD_MIN_COLUMNS } from "../../widgets/lcdText";
import { CheckField, Hint, NumberField, PanelSection, Row } from "../controls";
import { AlignRow, ColorRow, ConditionSection, TemplateHint, TemplateRow, UnlitLookSection, ValueSection, type UnlitText } from "../fields";
import { withPatch } from "../ops";
import type { EditorProps, KindForm } from "./form";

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

export const lcdForm: KindForm<Lcd> = { Look: LcdLookTab, Data: LcdData };
