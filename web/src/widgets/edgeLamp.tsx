import styled from "@emotion/styled";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { EdgeLamp } from "../layout/types";
import { PanelSection } from "../editor/controls";
import { ColorRow, ConditionSection, TemplateHint, TemplateRow } from "../editor/fields";
import { Body, Main, Sub } from "./parts";
import { base, defineKind, litBy, type EditorProps, type Resolved } from "./kind";

export interface LampResolved extends Resolved {
  lit: boolean;
  label?: string;
  sublabel?: string;
}

/** A lamp's glow in its color (the cell's --widget-color). */
export const glow = (px: number) => `0 0 ${px}px color-mix(in srgb, var(--widget-color) 70%, transparent)`;

/** The lamp color when a lamp doesn't set one. */
export const LAMP_COLOR = themeRef("active");

const EdgeBody = styled(Body)`
  padding-left: 18px;
  & > span {
    transition: color 0.2s;
  }
  &::before {
    content: "";
    position: absolute;
    left: 6px;
    top: 14%;
    bottom: 14%;
    width: 4px;
    border-radius: 2px;
    background: var(--theme-frame);
    transition: background 0.2s, box-shadow 0.2s;
  }
  &[data-lit="false"] > span:first-of-type {
    color: var(--theme-muted);
  }
  &[data-lit="true"]::before {
    background: var(--widget-color);
    box-shadow: ${glow(10)};
  }
  &[data-lit="true"] > span + span {
    color: color-mix(in srgb, var(--widget-color) 65%, white);
  }
`;

/** The "Lit when" section every lamp has. */
export function LitSection({ value, onChange, ctx, hint }: { value: EdgeLamp["lit"]; onChange: (lit: EdgeLamp["lit"]) => void; ctx: EditorProps<EdgeLamp>["ctx"]; hint?: string }) {
  return <ConditionSection title="Lit when" hint={hint} value={value} onChange={onChange} ctx={ctx} emptyText="Never lit. Choose a field to light it when…" />;
}

function EdgeLampEditor({ widget, ctx, theme, onPatch }: EditorProps<EdgeLamp>) {
  return (
    <>
      <PanelSection>
        <h3>Edge lamp</h3>
        <TemplateRow label="Label" value={widget.label} onChange={(label) => onPatch({ label: label ?? "" }, "label")} placeholder="e.g. GEAR" ctx={ctx} />
        <TemplateRow label="Second line" value={widget.sublabel} onChange={(sublabel) => onPatch({ sublabel }, "sublabel")} placeholder="e.g. DOWN" ctx={ctx} />
        <TemplateHint />
        <ColorRow label="Lamp" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Active" defaultColor={LAMP_COLOR} />
      </PanelSection>
      <LitSection value={widget.lit} onChange={(lit) => onPatch({ lit }, "lit")} ctx={ctx} />
    </>
  );
}

/** A bar on the leading edge that lights, the label beside it. */
export const edgeLampKind = defineKind<EdgeLamp, LampResolved>({
  kind: "edge-lamp",
  label: "Edge lamp",
  hint: "A lit bar beside a label",
  group: "readouts",
  text: "sans",
  size: { w: 2, h: 1 },
  create: () => ({ label: "LAMP" }),
  name: (w) => w.label,
  resolve: (w, ctx, o) => ({
    ...base("idle", o, { color: w.color ?? LAMP_COLOR }),
    lit: litBy(w.lit, ctx),
    label: renderTemplate(w.label, ctx),
    sublabel: w.sublabel === undefined ? undefined : renderTemplate(w.sublabel, ctx),
  }),
  Renderer: ({ resolved }) => (
    <EdgeBody alignTo="left" data-lit={resolved.lit}>
      <Main>{resolved.label}</Main>
      {resolved.sublabel && <Sub>{resolved.sublabel}</Sub>}
    </EdgeBody>
  ),
  Editor: EdgeLampEditor,
});
