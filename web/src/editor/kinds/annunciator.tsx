import type { Annunciator } from "../../layout/types";
import { ANNUNCIATOR_DEFAULTS } from "../../widgets/annunciator";
import { Hint, PanelSection } from "../controls";
import { ColorRow, TemplateRow } from "../fields";
import { ValueRefField } from "../ValueRefField";
import type { EditorProps, KindForm } from "./form";

function AnnunciatorLook({ widget, ctx, theme, onPatch }: EditorProps<Annunciator>) {
  return (
    <>
      <PanelSection>
        <h3>Annunciator</h3>
        <TemplateRow label="Label" value={widget.label} onChange={(label) => onPatch({ label: label ?? "" }, "label")} placeholder="e.g. SHLD" ctx={ctx} maxLength={24} />
        <TemplateRow label="Second line" value={widget.sublabel} onChange={(sublabel) => onPatch({ sublabel }, "sublabel")} placeholder="optional" ctx={ctx} />
      </PanelSection>
      <PanelSection>
        <h3>Colors</h3>
        <ColorRow label="Nominal" value={widget.nominal} onChange={(nominal) => onPatch({ nominal }, "nominal")} theme={theme} defaultLabel="Standby" defaultColor={ANNUNCIATOR_DEFAULTS.nominal} />
        <ColorRow label="Caution" value={widget.caution} onChange={(caution) => onPatch({ caution }, "caution")} theme={theme} defaultLabel="Processing" defaultColor={ANNUNCIATOR_DEFAULTS.caution} />
        <ColorRow label="Warning" value={widget.warning} onChange={(warning) => onPatch({ warning }, "warning")} theme={theme} defaultLabel="Not sent" defaultColor={ANNUNCIATOR_DEFAULTS.warning} />
      </PanelSection>
    </>
  );
}

function AnnunciatorData({ widget, ctx, onPatch }: EditorProps<Annunciator>) {
  return (
    <>
      <PanelSection>
        <h3>Reads</h3>
        <ValueRefField value={widget.source} onChange={(source) => onPatch({ source }, "source")} sections={ctx.sections} emptyText="Choose an annunciator field" />
        <Hint>
          A game annunciator: vehicle › state.annunciators.… It's off, nominal, caution (minor) or warning (major), steady or flashing. Other values are off; a yes/no field lights it as a
          warning.
        </Hint>
      </PanelSection>
    </>
  );
}

export const annunciatorForm: KindForm<Annunciator> = { Look: AnnunciatorLook, Data: AnnunciatorData };
