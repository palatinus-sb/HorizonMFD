import type { Weapons } from "../../layout/types";
import { DEFAULT_EMPTY, DEFAULT_READY } from "../../widgets/weapons";
import { CheckField, Hint, PanelSection } from "../controls";
import { ColorRow, TemplateRow } from "../fields";
import type { EditorProps, KindForm } from "./form";

function WeaponsLook({ widget, ctx, theme, onPatch }: EditorProps<Weapons>) {
  return (
    <>
      <PanelSection>
        <h3>Weapons</h3>
        <TemplateRow label="Title" value={widget.label} onChange={(label) => onPatch({ label }, "label")} placeholder="optional, e.g. WEAPONS" ctx={ctx} maxLength={24} />
        <CheckField checked={widget.separate ?? false} onChange={(on) => onPatch({ separate: on || undefined }, "separate")} label="A line for every weapon (not one per type)" />
        <CheckField checked={widget.showMaker ?? false} onChange={(on) => onPatch({ showMaker: on || undefined }, "showMaker")} label="The maker's code before the name (KLWE…)" />
        <TemplateRow label="Without any" value={widget.emptyText} onChange={(emptyText) => onPatch({ emptyText }, "emptyText")} placeholder={DEFAULT_EMPTY} ctx={ctx} maxLength={60} />
      </PanelSection>
      <PanelSection>
        <h3>Colors</h3>
        <ColorRow label="Ready" value={widget.readyColor} onChange={(readyColor) => onPatch({ readyColor }, "readyColor")} theme={theme} defaultLabel="Available" defaultColor={DEFAULT_READY} />
      </PanelSection>
    </>
  );
}

function WeaponsData() {
  return (
    <PanelSection>
      <h3>Weapons</h3>
      <Hint>Read from weapons › weapons. A light is on when its gun is ready to fire, an outline when it isn&apos;t, and grey without power.</Hint>
    </PanelSection>
  );
}

export const weaponsForm: KindForm<Weapons> = { Look: WeaponsLook, Data: WeaponsData };
