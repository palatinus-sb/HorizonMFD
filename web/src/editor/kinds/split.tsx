import type { SplitButton } from "../../layout/types";
import { LEGEND_DEFAULTS } from "../../widgets/split";
import { Hint, PanelSection } from "../controls";
import { LegendDataSection, LegendLookSection } from "../fields";
import type { EditorProps, KindForm } from "./form";

function SplitButtonLook({ widget, ctx, theme, onPatch }: EditorProps<SplitButton>) {
  return (
    <>
      <PanelSection>
        <h3>Split-legend button</h3>
        <Hint>Two legends, each a lamp of its own; when each lights or blinks is in the Data tab.</Hint>
      </PanelSection>
      <LegendLookSection title="Upper legend" legend={widget.top} defaultLabel="Processing" defaultColor={LEGEND_DEFAULTS.top} ctx={ctx} theme={theme} onChange={(top, field) => onPatch({ top }, `top.${field}`)} />
      <LegendLookSection title="Lower legend" legend={widget.bottom} defaultLabel="Standby" defaultColor={LEGEND_DEFAULTS.bottom} ctx={ctx} theme={theme} onChange={(bottom, field) => onPatch({ bottom }, `bottom.${field}`)} boxable />
    </>
  );
}

function SplitButtonData({ widget, ctx, onPatch }: EditorProps<SplitButton>) {
  return (
    <>
      <PanelSection>
        <Hint>Each legend lights while held (if asked), blinks for a while after a press or by a condition, or shines by a condition.</Hint>
      </PanelSection>
      <LegendDataSection title="Upper legend" legend={widget.top} ctx={ctx} onChange={(top, field) => onPatch({ top }, `top.${field}`)} />
      <LegendDataSection title="Lower legend" legend={widget.bottom} ctx={ctx} onChange={(bottom, field) => onPatch({ bottom }, `bottom.${field}`)} />
    </>
  );
}

export const splitButtonForm: KindForm<SplitButton> = { Look: SplitButtonLook, Data: SplitButtonData };
