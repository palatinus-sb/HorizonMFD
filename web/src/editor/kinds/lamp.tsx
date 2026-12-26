import type { EdgeLamp, LampLook } from "../../layout/types";
import type { ValueContext } from "../../layout/values";
import type { LampFields } from "../../widgets/edgeLamp";
import { ConditionSection, UnlitLookSection, type UnlitText } from "../fields";
import { withPatch } from "../ops";

// The sections every lamp's form has (edge lamp, HUD tag, icon lamp).

/** The "Lit when" section every lamp has. */
export function LitSection({ value, onChange, ctx, hint }: { value: EdgeLamp["lit"]; onChange: (lit: EdgeLamp["lit"]) => void; ctx: ValueContext; hint?: string }) {
  return <ConditionSection title="Lit when" hint={hint} value={value} onChange={onChange} ctx={ctx} emptyText="Never lit. Choose a field to light it when…" />;
}

interface LampUnlitProps {
  widget: Pick<LampFields, "unlit" | "label" | "sublabel">;
  onPatch: (patch: { unlit?: LampLook }, field: string) => void;
  ctx: ValueContext;
  theme?: Record<string, string>;
  /** Whether it has a second line. Default: yes. */
  sublabel?: boolean;
  defaultLabel: string;
  defaultColor: string;
}

/** A lamp's unlit look (Look tab): the lit text unless it's made different, and a color. */
export function LampUnlitSection({ widget, onPatch, ctx, theme, sublabel = true, defaultLabel, defaultColor }: LampUnlitProps) {
  const unlit = widget.unlit;
  const set = (patch: Partial<LampLook>, field: string) => {
    const next = withPatch(unlit ?? {}, patch);
    onPatch({ unlit: Object.keys(next).length > 0 ? next : undefined }, `unlit.${field}`);
  };
  const texts: UnlitText[] = [{ label: "Label", shared: widget.label, value: unlit?.label, onChange: (label) => set({ label }, "label") }];
  if (sublabel) texts.push({ label: "Second line", shared: widget.sublabel, value: unlit?.sublabel, onChange: (s) => set({ sublabel: s }, "sublabel") });
  const onTexts = ([label, second]: (string | undefined)[]) => set(sublabel ? { label, sublabel: second } : { label }, "text");
  return (
    <UnlitLookSection
      texts={texts}
      onTexts={onTexts}
      color={unlit?.color}
      onColor={(color) => set({ color }, "color")}
      onReset={() => onPatch({ unlit: undefined }, "unlit")}
      defaultLabel={defaultLabel}
      defaultColor={defaultColor}
      ctx={ctx}
      theme={theme}
    />
  );
}
