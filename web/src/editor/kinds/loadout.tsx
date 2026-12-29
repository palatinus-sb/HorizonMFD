import type { Loadout } from "../../layout/types";
import { DEFAULT_EMPTY, DEFAULT_FIGURE } from "../../widgets/loadout";
import { themeRef } from "../../layout/theme";
import { CheckField, Hint, PanelSection, Row, SelectField } from "../controls";
import { ColorRow, TemplateRow } from "../fields";
import { FIGURE_DISPLAYS } from "./figure";
import type { EditorProps, KindForm } from "./form";

function LoadoutLook({ widget, ctx, theme, onPatch }: EditorProps<Loadout>) {
  const armor = widget.showArmor !== false;
  const figure = armor && widget.armor !== "names";
  return (
    <>
      <PanelSection>
        <h3>Loadout</h3>
        <TemplateRow label="Title" value={widget.label} onChange={(label) => onPatch({ label }, "label")} placeholder="optional, e.g. LOADOUT" ctx={ctx} maxLength={24} />
        <CheckField checked={armor} onChange={(on) => onPatch({ showArmor: on ? undefined : false }, "showArmor")} label="Armor" />
        {armor && <Row label="Armor as">{(id) => <SelectField id={id} value={widget.armor ?? "both"} options={FIGURE_DISPLAYS} onChange={(next) => onPatch({ armor: next === "both" ? undefined : next }, "armor")} />}</Row>}
        {figure && <CheckField checked={widget.markInjuries ?? false} onChange={(on) => onPatch({ markInjuries: on || undefined }, "markInjuries")} label="Mark injuries on the figure" />}
        <CheckField checked={widget.showWeapons !== false} onChange={(on) => onPatch({ showWeapons: on ? undefined : false }, "showWeapons")} label="Weapons and tools" />
        <CheckField checked={widget.showSupplies !== false} onChange={(on) => onPatch({ showSupplies: on ? undefined : false }, "showSupplies")} label="Supplies (magazines, pens, grenades…)" />
        <TemplateRow label="Without any" value={widget.emptyText} onChange={(emptyText) => onPatch({ emptyText }, "emptyText")} placeholder={DEFAULT_EMPTY} ctx={ctx} maxLength={60} />
      </PanelSection>
      <PanelSection>
        <h3>Colors</h3>
        <ColorRow label="In hand" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Active" defaultColor={themeRef("active")} />
        {figure && (
          <ColorRow label="Figure" value={widget.figureColor} onChange={(figureColor) => onPatch({ figureColor }, "figureColor")} theme={theme} defaultLabel="Standby" defaultColor={DEFAULT_FIGURE} />
        )}
      </PanelSection>
    </>
  );
}

function LoadoutData() {
  return (
    <PanelSection>
      <h3>Loadout</h3>
      <Hint>
        Read from the game&apos;s log (log_loadout). L, M and H are light, medium and heavy armor. The log doesn&apos;t always say when something is put away, so an item can stay listed until another takes its place or you respawn.
      </Hint>
    </PanelSection>
  );
}

export const loadoutForm: KindForm<Loadout> = { Look: LoadoutLook, Data: LoadoutData };
