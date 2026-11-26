import { useCallback } from "react";
import type { WidgetStyle } from "../layout/types";
import { ColorField } from "./ColorField";
import type { PanelProps } from "./ContentPanel";
import { Hint, PanelSection, Row, SelectField, TextField, type Option } from "./controls";
import { withPatch } from "./ops";

type FontSize = NonNullable<WidgetStyle["fontSize"]> | "";

const FONT_SIZES: Option<FontSize>[] = [
  { value: "", label: "Default" },
  { value: "s", label: "Small" },
  { value: "m", label: "Medium" },
  { value: "l", label: "Large" },
  { value: "xl", label: "Extra large" },
];

/** The widget's base look (docs/PLAN.md 2.5.1). Each state can override it (6b: States). */
export function LookPanel({ widget, theme, onPatch }: Pick<PanelProps, "widget" | "theme" | "onPatch">) {
  const style = widget.style ?? {};
  const set = useCallback(
    (patch: Partial<WidgetStyle>, field: string) => {
      const next = withPatch(style, patch);
      onPatch({ style: Object.keys(next).length > 0 ? next : undefined }, `style.${field}`);
    },
    [style, onPatch],
  );
  const onBackground = useCallback((background: string | undefined) => set({ background }, "background"), [set]);
  const onForeground = useCallback((foreground: string | undefined) => set({ foreground }, "foreground"), [set]);
  const onBorder = useCallback((border: string | undefined) => set({ border }, "border"), [set]);
  const onGlow = useCallback((glow: string | undefined) => set({ glow }, "glow"), [set]);
  const onFontSize = useCallback((fontSize: FontSize) => set({ fontSize: fontSize || undefined }, "fontSize"), [set]);
  const onClassName = useCallback((className: string | undefined) => set({ className: className?.trim() || undefined }, "className"), [set]);

  return (
    <PanelSection>
      <h3>Colors</h3>
      <Row label="Background">{(id) => <ColorField id={id} value={style.background} onChange={onBackground} theme={theme} />}</Row>
      <Row label="Text and icon">{(id) => <ColorField id={id} value={style.foreground} onChange={onForeground} theme={theme} />}</Row>
      <Row label="Border">{(id) => <ColorField id={id} value={style.border} onChange={onBorder} theme={theme} />}</Row>
      <Row label="Glow">{(id) => <ColorField id={id} value={style.glow} onChange={onGlow} theme={theme} placeholder="none" />}</Row>
      <Hint>The glow shows while the widget is active. Any CSS color works, e.g. <code>#3dd68c</code> or <code>rgb(255 80 80 / 50%)</code>.</Hint>
      <Row label="Text size">{(id) => <SelectField id={id} value={style.fontSize ?? ""} options={FONT_SIZES} onChange={onFontSize} />}</Row>
      <Row label="CSS class">{(id) => <TextField id={id} value={style.className} onChange={onClassName} placeholder="for custom CSS (later)" maxLength={64} />}</Row>
    </PanelSection>
  );
}
