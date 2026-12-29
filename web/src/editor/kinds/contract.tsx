import { themeRef } from "../../layout/theme";
import type { Contract, ContractShow } from "../../layout/types";
import { defaultEmpty } from "../../widgets/contract";
import { CheckField, Hint, PanelSection, Row, SelectField, type Option } from "../controls";
import { ColorRow, TemplateRow } from "../fields";
import type { EditorProps, KindForm } from "./form";

const LOOKS: Option<NonNullable<Contract["look"]>>[] = [
  { value: "card", label: "Card" },
  { value: "compact", label: "Compact (two lines)" },
];

const SHOWS: Option<ContractShow>[] = [
  { value: "tracked", label: "The tracked one" },
  { value: "list", label: "A list of all" },
  { value: "both", label: "The tracked one, tap for the list" },
];

function ContractLook({ widget, ctx, theme, onPatch }: EditorProps<Contract>) {
  const look = widget.look ?? "card";
  const show = widget.show ?? "tracked";
  const list = show === "list";
  return (
    <>
      <PanelSection>
        <h3>Contract</h3>
        <Row label="Shows">{(id) => <SelectField id={id} value={show} options={SHOWS} onChange={(next) => onPatch({ show: next === "tracked" ? undefined : next }, "show")} />}</Row>
        <Row label="Style">{(id) => <SelectField id={id} value={look} options={LOOKS} onChange={(next) => onPatch({ look: next === "card" ? undefined : next }, "look")} />}</Row>
        {look === "card" && (
          <>
            <TemplateRow label="Title" value={widget.label} onChange={(label) => onPatch({ label }, "label")} placeholder="optional, e.g. CONTRACT" ctx={ctx} maxLength={24} />
            {!list && <CheckField checked={widget.showGiver !== false} onChange={(on) => onPatch({ showGiver: on ? undefined : false }, "showGiver")} label="Who gave it" />}
          </>
        )}
        <CheckField checked={widget.showProgress !== false} onChange={(on) => onPatch({ showProgress: on ? undefined : false }, "showProgress")} label="Objectives done" />
        {!list && <CheckField checked={widget.showTime !== false} onChange={(on) => onPatch({ showTime: on ? undefined : false }, "showTime")} label="Time left, when it has a limit" />}
        <TemplateRow label="Without one" value={widget.emptyText} onChange={(emptyText) => onPatch({ emptyText }, "emptyText")} placeholder={defaultEmpty(widget)} ctx={ctx} maxLength={60} />
      </PanelSection>
      <PanelSection>
        <h3>Colors</h3>
        <ColorRow label={show === "tracked" ? "Progress" : "Accent"} value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Active" defaultColor={themeRef("active")} />
      </PanelSection>
    </>
  );
}

function ContractData() {
  return (
    <PanelSection>
      <h3>Contract</h3>
      <Hint>The tracked contract is read from actor › state.tracked_contract, all others from the game&apos;s log (log_contracts), which has no giver or time limit for them.</Hint>
      <Hint>Tapping a contract in the list only shows it on that device. Tracking another one takes the mobiGlas.</Hint>
    </PanelSection>
  );
}

export const contractForm: KindForm<Contract> = { Look: ContractLook, Data: ContractData };
