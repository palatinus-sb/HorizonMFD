import styled from "@emotion/styled";
import type { Condition, Legend } from "../../layout/types";
import type { ValueContext } from "../../layout/values";
import { ConditionEditor } from "../ConditionEditor";
import { CheckField, Hint, NumberField, PanelSection, Row } from "../controls";
import { withPatch } from "../ops";
import { ColorRow, SteadyField } from "./basic";
import { TemplateRow } from "./template";

interface LegendProps {
  title: string;
  legend: Legend;
  defaultLabel: string;
  defaultColor: string;
  ctx: ValueContext;
  theme?: Record<string, string>;
  onChange: (legend: Legend, field: string) => void;
  /** Offer a box around the legend (the lower one, as on an airliner's panel). */
  boxable?: boolean;
}

const SubHead = styled.h4`
  margin: 6px 0 0;
  color: var(--ant-color-text-secondary);
  font-size: 12px;
  font-weight: 600;
`;

/** One legend of a split-legend button, how it looks (Look tab). */
export function LegendLookSection({ title, legend, defaultLabel, defaultColor, ctx, theme, onChange, boxable }: LegendProps) {
  const set = (patch: Partial<Legend>, field: string) => onChange(withPatch(legend, patch), field);
  const onText = (text: string | undefined) => set({ text: text ?? "" }, "text");
  const onColor = (color: string | undefined) => set({ color }, "color");
  const onBoxed = (boxed: boolean) => set({ boxed: boxed || undefined }, "boxed");
  return (
    <PanelSection>
      <h3>{title}</h3>
      <TemplateRow label="Legend" value={legend.text} onChange={onText} placeholder="e.g. FAULT" ctx={ctx} maxLength={24} />
      <ColorRow label="Color" value={legend.color} onChange={onColor} theme={theme} defaultLabel={defaultLabel} defaultColor={defaultColor} />
      {boxable && <CheckField checked={legend.boxed ?? false} onChange={onBoxed} label="Box around the legend" />}
    </PanelSection>
  );
}

/** One legend of a split-legend button, when it lights (Data tab): a lamp of its own. */
export function LegendDataSection({ title, legend, ctx, onChange }: Pick<LegendProps, "title" | "legend" | "ctx" | "onChange">) {
  const set = (patch: Partial<Legend>, field: string) => onChange(withPatch(legend, patch), field);
  const onLit = (litWhen: Condition | undefined) => set({ litWhen }, "litWhen");
  const onBlink = (blinkWhen: Condition | undefined) => set({ blinkWhen }, "blinkWhen");
  const onHeld = (held: boolean) => set({ litWhileHeld: held || undefined }, "litWhileHeld");
  const onPending = (pendingMs: number | undefined) => set({ pendingMs: pendingMs || undefined }, "pendingMs");
  const onSteady = (pendingSteady: true | undefined) => set({ pendingSteady }, "pendingSteady");
  return (
    <PanelSection>
      <h3>{title}</h3>
      <CheckField checked={legend.litWhileHeld ?? false} onChange={onHeld} label="Light while held" />
      <SubHead>Lit when</SubHead>
      <ConditionEditor value={legend.litWhen} onChange={onLit} ctx={ctx} emptyText="Not by a condition. Choose a field to light it when…" />
      <SubHead>Blinking when</SubHead>
      <ConditionEditor value={legend.blinkWhen} onChange={onBlink} ctx={ctx} emptyText="Not by a condition. Choose a field to blink it when… (e.g. spooling)" />
      <Row label="After a press (ms)">
        {(id) => <NumberField id={id} value={legend.pendingMs} onChange={onPending} min={0} max={10000} integer placeholder="off" />}
      </Row>
      <SteadyField value={legend.pendingSteady} onChange={onSteady} label="Steady after a press (no blinking)" />
      <Hint>After a press it blinks (or lights steadily) until this runs out or this legend's own conditions change: quick feedback while the game catches up.</Hint>
    </PanelSection>
  );
}
