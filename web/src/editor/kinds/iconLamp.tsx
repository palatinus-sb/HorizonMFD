import { themeRef } from "../../layout/theme";
import type { IconLamp } from "../../layout/types";
import { LAMP_COLOR } from "../../widgets/edgeLamp";
import { PanelSection } from "../controls";
import { ColorRow, TemplateRow } from "../fields";
import { IconField } from "../IconField";
import type { EditorProps, KindForm } from "./form";
import { LampUnlitSection, LitSection } from "./lamp";

function IconLampLook({ widget, ctx, theme, onPatch }: EditorProps<IconLamp>) {
  return (
    <>
      <PanelSection>
        <h3>Icon lamp</h3>
        <IconField value={widget.icon} onChange={(icon) => onPatch({ icon }, "icon")} />
        <TemplateRow label="Label" value={widget.label} onChange={(label) => onPatch({ label }, "label")} placeholder="optional" ctx={ctx} />
        <TemplateRow label="Second line" value={widget.sublabel} onChange={(sublabel) => onPatch({ sublabel }, "sublabel")} placeholder="optional" ctx={ctx} />
        <ColorRow label="Lit color" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Active" defaultColor={LAMP_COLOR} />
      </PanelSection>
      <LampUnlitSection widget={widget} onPatch={onPatch} ctx={ctx} theme={theme} defaultLabel="Dim text" defaultColor={themeRef("muted")} />
    </>
  );
}

function IconLampData({ widget, ctx, onPatch }: EditorProps<IconLamp>) {
  return <LitSection value={widget.lit} onChange={(lit) => onPatch({ lit }, "lit")} ctx={ctx} />;
}

export const iconLampForm: KindForm<IconLamp> = { Look: IconLampLook, Data: IconLampData };
