import { themeRef } from "../../layout/theme";
import type { HudTag } from "../../layout/types";
import { LAMP_COLOR } from "../../widgets/edgeLamp";
import { PanelSection } from "../controls";
import { ColorRow, TemplateRow, ValueSection } from "../fields";
import type { EditorProps, KindForm } from "./form";
import { LampUnlitSection, LitSection } from "./lamp";

function HudTagLook({ widget, ctx, theme, onPatch }: EditorProps<HudTag>) {
  return (
    <>
      <PanelSection>
        <h3>HUD tag</h3>
        <TemplateRow label="Label" value={widget.label} onChange={(label) => onPatch({ label: label ?? "" }, "label")} placeholder="e.g. ASSIST" ctx={ctx} binding={widget.value} />
        <ColorRow label="Lit color" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Active" defaultColor={LAMP_COLOR} />
      </PanelSection>
      <LampUnlitSection widget={widget} onPatch={onPatch} ctx={ctx} theme={theme} sublabel={false} defaultLabel="Text" defaultColor={themeRef("text")} />
    </>
  );
}

function HudTagData({ widget, ctx, theme, onPatch }: EditorProps<HudTag>) {
  return (
    <>
      <ValueSection title="Value (under the label)" value={widget.value} onChange={(value, field) => onPatch({ value }, field)} ctx={ctx} theme={theme} emptyText="No value line" />
      <LitSection value={widget.lit} onChange={(lit) => onPatch({ lit }, "lit")} ctx={ctx} hint="Optional: the box and value take the lit color." />
    </>
  );
}

export const hudTagForm: KindForm<HudTag> = { Look: HudTagLook, Data: HudTagData };
