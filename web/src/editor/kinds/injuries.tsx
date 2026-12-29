import type { FigureDisplay, Injuries } from "../../layout/types";
import { DEFAULT_EMPTY, DEFAULT_FIGURE } from "../../widgets/injuries";
import { Hint, PanelSection, Row, SelectField } from "../controls";
import { ColorRow, TemplateRow } from "../fields";
import { FIGURE_DISPLAYS } from "./figure";
import type { EditorProps, KindForm } from "./form";

function InjuriesLook({ widget, ctx, theme, onPatch }: EditorProps<Injuries>) {
  const show: FigureDisplay = widget.show ?? "both";
  return (
    <>
      <PanelSection>
        <h3>Injuries</h3>
        <TemplateRow label="Title" value={widget.label} onChange={(label) => onPatch({ label }, "label")} placeholder="optional, e.g. INJURIES" ctx={ctx} maxLength={24} />
        <Row label="Shows">{(id) => <SelectField id={id} value={show} options={FIGURE_DISPLAYS} onChange={(next) => onPatch({ show: next === "both" ? undefined : next }, "show")} />}</Row>
        {show !== "figure" && <TemplateRow label="Without any" value={widget.emptyText} onChange={(emptyText) => onPatch({ emptyText }, "emptyText")} placeholder={DEFAULT_EMPTY} ctx={ctx} maxLength={60} />}
      </PanelSection>
      {show !== "names" && (
        <PanelSection>
          <h3>Colors</h3>
          <ColorRow label="Figure" value={widget.figureColor} onChange={(figureColor) => onPatch({ figureColor }, "figureColor")} theme={theme} defaultLabel="Standby" defaultColor={DEFAULT_FIGURE} />
          <Hint>Minor injuries are in the theme&apos;s text color, moderate ones in its processing color and severe ones in its not-sent color.</Hint>
        </PanelSection>
      )}
    </>
  );
}

function InjuriesData() {
  return (
    <PanelSection>
      <h3>Injuries</h3>
      <Hint>
        Read from the game&apos;s log (log_injuries), with the game in English only. The log doesn&apos;t say when one is healed: all are cleared once your maximum health is back at 100, or when you respawn.
      </Hint>
    </PanelSection>
  );
}

export const injuriesForm: KindForm<Injuries> = { Look: InjuriesLook, Data: InjuriesData };
