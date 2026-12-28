import { themeRef } from "../../layout/theme";
import type { Location } from "../../layout/types";
import { DEFAULT_ARMISTICE } from "../../widgets/location";
import { CheckField, Hint, PanelSection, Row, SelectField, type Option } from "../controls";
import { AlignRow, ColorRow } from "../fields";
import type { EditorProps, KindForm } from "./form";

const LOOKS: Option<NonNullable<Location["look"]>>[] = [
  { value: "place", label: "Place first" },
  { value: "tree", label: "Indented tree" },
];

function LocationLook({ widget, theme, onPatch }: EditorProps<Location>) {
  return (
    <>
      <PanelSection>
        <h3>Location</h3>
        <Row label="Style">{(id) => <SelectField id={id} value={widget.look ?? "place"} options={LOOKS} onChange={(next) => onPatch({ look: next === "place" ? undefined : next }, "look")} />}</Row>
        <AlignRow value={widget.align} fallback="left" onChange={(align) => onPatch({ align }, "align")} />
        <CheckField checked={widget.showSystem !== false} onChange={(on) => onPatch({ showSystem: on ? undefined : false }, "showSystem")} label="Star system" />
        <CheckField checked={widget.showBetween !== false} onChange={(on) => onPatch({ showBetween: on ? undefined : false }, "showBetween")} label="Places in between (planet, moon…)" />
        <CheckField checked={widget.showPlace !== false} onChange={(on) => onPatch({ showPlace: on ? undefined : false }, "showPlace")} label="Where you are" />
        <CheckField checked={widget.showJurisdiction !== false} onChange={(on) => onPatch({ showJurisdiction: on ? undefined : false }, "showJurisdiction")} label="Jurisdiction" />
        <CheckField checked={widget.showArmistice !== false} onChange={(on) => onPatch({ showArmistice: on ? undefined : false }, "showArmistice")} label="Badge in armistice zones" />
      </PanelSection>
      <PanelSection>
        <h3>Colors</h3>
        <ColorRow label="Place" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Text" defaultColor={themeRef("text")} />
        <ColorRow label="Armistice" value={widget.armisticeColor} onChange={(armisticeColor) => onPatch({ armisticeColor }, "armisticeColor")} theme={theme} defaultLabel="Info" defaultColor={DEFAULT_ARMISTICE} />
      </PanelSection>
    </>
  );
}

function LocationData() {
  return (
    <PanelSection>
      <h3>Location</h3>
      <Hint>Read from actor › state.location.</Hint>
    </PanelSection>
  );
}

export const locationForm: KindForm<Location> = { Look: LocationLook, Data: LocationData };
