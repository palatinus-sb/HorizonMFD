import { messageOf } from "../../layout/quantum";
import { themeRef } from "../../layout/theme";
import type { QuantumPhase, QuantumTravel, ValueRef } from "../../layout/types";
import { DEFAULT_SOURCE, PHASE_LABELS } from "../../widgets/quantum";
import { CheckField, Hint, PanelSection, Row, TextField } from "../controls";
import { ColorRow, TemplateRow } from "../fields";
import { withPatch } from "../ops";
import { ValueRefField } from "../ValueRefField";
import type { EditorProps, KindForm } from "./form";

const PHASE_NAMES: Record<QuantumPhase, string> = {
  off: "Offline",
  idle: "Standby",
  spooling: "Spooling",
  online: "Online",
  calibrating: "Calibrating",
  ready: "Ready",
  traveling: "Traveling",
  cooldown: "Cooldown",
};

const PHASES = Object.keys(PHASE_LABELS) as QuantumPhase[];

function QuantumLook({ widget, ctx, theme, onPatch }: EditorProps<QuantumTravel>) {
  const setPhaseLabel = (phase: QuantumPhase, text: string | undefined) => {
    const next = withPatch(widget.phaseLabels ?? {}, { [phase]: text });
    onPatch({ phaseLabels: Object.keys(next).length > 0 ? next : undefined }, `phaseLabels.${phase}`);
  };
  return (
    <>
      <PanelSection>
        <h3>Quantum travel</h3>
        <TemplateRow label="Title" value={widget.label} onChange={(label) => onPatch({ label }, "label")} placeholder="optional, e.g. QT" ctx={ctx} maxLength={24} />
        <CheckField checked={widget.showDistance !== false} onChange={(on) => onPatch({ showDistance: on ? undefined : false }, "showDistance")} label="Distance left while traveling" />
        <CheckField checked={widget.showDestination !== false} onChange={(on) => onPatch({ showDestination: on ? undefined : false }, "showDestination")} label="Destination while traveling" />
      </PanelSection>
      <PanelSection>
        <h3>Phase texts</h3>
        {PHASES.map((phase) => (
          <Row key={phase} label={PHASE_NAMES[phase]}>
            {(id) => <TextField id={id} value={widget.phaseLabels?.[phase]} onChange={(text) => setPhaseLabel(phase, text)} placeholder={PHASE_LABELS[phase]} maxLength={16} />}
          </Row>
        ))}
      </PanelSection>
      <PanelSection>
        <h3>Colors</h3>
        <ColorRow label="Spooling / calibrating" value={widget.alignColor} onChange={(alignColor) => onPatch({ alignColor }, "alignColor")} theme={theme} defaultLabel="Standby" defaultColor={themeRef("standby")} />
        <ColorRow label="Ready" value={widget.readyColor} onChange={(readyColor) => onPatch({ readyColor }, "readyColor")} theme={theme} defaultLabel="Available" defaultColor={themeRef("success")} />
        <ColorRow label="Traveling" value={widget.travelColor} onChange={(travelColor) => onPatch({ travelColor }, "travelColor")} theme={theme} defaultLabel="Standby" defaultColor={themeRef("standby")} />
        <ColorRow label="Cooldown" value={widget.cooldownColor} onChange={(cooldownColor) => onPatch({ cooldownColor }, "cooldownColor")} theme={theme} defaultLabel="Not sent" defaultColor={themeRef("rejected")} />
        <Hint>The arcs keep the ready color while traveling; the traveling color is for the ETA's label and the progress bar.</Hint>
      </PanelSection>
    </>
  );
}

function QuantumData({ widget, ctx, onPatch }: EditorProps<QuantumTravel>) {
  const source = widget.source ?? DEFAULT_SOURCE;
  const stateField = { ...source, path: source.path ? `${source.path}.state` : "state" };
  const onField = (ref: ValueRef | undefined) => {
    const next = ref ? messageOf(ref) : undefined;
    onPatch({ source: next && (next.section !== DEFAULT_SOURCE.section || next.path !== DEFAULT_SOURCE.path) ? next : undefined }, "source");
  };
  return (
    <PanelSection>
      <h3>Reads</h3>
      <ValueRefField value={stateField} onChange={onField} sections={ctx.sections} emptyText="Choose the quantum travel state" />
      <Hint>
        The quantum drive's state field: vehicle › state.quantum_travel.state. The widget reads the spool, calibration, ETA, distance and destination next to it, and shows offline in SCM or stealth mode (state.master_mode). Removing it goes back to that default.
      </Hint>
    </PanelSection>
  );
}

export const quantumForm: KindForm<QuantumTravel> = { Look: QuantumLook, Data: QuantumData };
