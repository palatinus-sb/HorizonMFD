import type { WidgetStyle } from "../layout/types";
import { ColorField } from "./ColorField";
import type { PanelProps } from "./ContentPanel";
import { Hint, PanelSection, Row } from "./controls";
import { withPatch } from "./ops";

/**
 * A display widget's colors (docs/PLAN.md 2.5.1). Buttons and toggles have none: each of their
 * states picks a frame color (States tab). The text size is on the Content tab.
 */
export function LookPanel({ widget, theme, onPatch }: Pick<PanelProps, "widget" | "theme" | "onPatch">) {
  const style = widget.style ?? {};
  const set = (patch: Partial<WidgetStyle>, field: string) => {
    const next = withPatch(style, patch);
    onPatch({ style: Object.keys(next).length > 0 ? next : undefined }, `style.${field}`);
  };
  const onBackground = (background: string | undefined) => set({ background }, "background");
  const onForeground = (foreground: string | undefined) => set({ foreground }, "foreground");
  const onBorder = (border: string | undefined) => set({ border }, "border");

  return (
    <PanelSection>
      <h3>Colors</h3>
      <Row label="Background">{(id) => <ColorField id={id} value={style.background} onChange={onBackground} theme={theme} />}</Row>
      <Row label="Text and icon">{(id) => <ColorField id={id} value={style.foreground} onChange={onForeground} theme={theme} />}</Row>
      <Row label="Border">{(id) => <ColorField id={id} value={style.border} onChange={onBorder} theme={theme} />}</Row>
      <Hint>Any CSS color works, e.g. <code>#3dd68c</code> or <code>rgb(255 80 80 / 50%)</code>.</Hint>
    </PanelSection>
  );
}
