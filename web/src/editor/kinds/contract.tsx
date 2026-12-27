import { themeRef } from "../../layout/theme";
import type { Contract } from "../../layout/types";
import { DEFAULT_EMPTY } from "../../widgets/contract";
import { CheckField, Hint, PanelSection, Row, SelectField, type Option } from "../controls";
import { ColorRow, TemplateRow } from "../fields";
import type { EditorProps, KindForm } from "./form";

const LOOKS: Option<NonNullable<Contract["look"]>>[] = [
  { value: "card", label: "Card" },
  { value: "compact", label: "Compact (two lines)" },
];

function ContractLook({ widget, ctx, theme, onPatch }: EditorProps<Contract>) {
  const look = widget.look ?? "card";
  return (
    <>
      <PanelSection>
        <h3>Contract</h3>
        <Row label="Style">{(id) => <SelectField id={id} value={look} options={LOOKS} onChange={(next) => onPatch({ look: next === "card" ? undefined : next }, "look")} />}</Row>
        {look === "card" && (
          <>
            <TemplateRow label="Title" value={widget.label} onChange={(label) => onPatch({ label }, "label")} placeholder="optional, e.g. CONTRACT" ctx={ctx} maxLength={24} />
            <CheckField checked={widget.showGiver !== false} onChange={(on) => onPatch({ showGiver: on ? undefined : false }, "showGiver")} label="Who gave it" />
          </>
        )}
        <CheckField checked={widget.showProgress !== false} onChange={(on) => onPatch({ showProgress: on ? undefined : false }, "showProgress")} label="Objectives done" />
        <CheckField checked={widget.showTime !== false} onChange={(on) => onPatch({ showTime: on ? undefined : false }, "showTime")} label="Time left, when it has a limit" />
        <TemplateRow label="Without one" value={widget.emptyText} onChange={(emptyText) => onPatch({ emptyText }, "emptyText")} placeholder={DEFAULT_EMPTY} ctx={ctx} maxLength={60} />
      </PanelSection>
      <PanelSection>
        <h3>Colors</h3>
        <ColorRow label="Progress" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Standby" defaultColor={themeRef("standby")} />
      </PanelSection>
    </>
  );
}

function ContractData() {
  return (
    <PanelSection>
      <h3>Contract</h3>
      <Hint>Read from actor › state.tracked_contract. The game only sends the contract you track, not the others you accepted.</Hint>
    </PanelSection>
  );
}

export const contractForm: KindForm<Contract> = { Look: ContractLook, Data: ContractData };
