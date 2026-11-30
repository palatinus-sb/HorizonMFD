import styled from "@emotion/styled";
import { renderTemplate } from "../layout/template";
import type { HudTag } from "../layout/types";
import { PanelSection } from "../editor/controls";
import { ColorRow, TemplateRow, ValueSection } from "../editor/fields";
import { Body } from "./parts";
import { LAMP_COLOR, LitSection, type LampResolved } from "./edgeLamp";
import { base, defineKind, litBy, type EditorProps } from "./kind";
import { boundValue } from "./value";

interface TagResolved extends LampResolved {
  value?: string;
}

const TagBody = styled(Body)`
  gap: 5px;
  --tag-color: color-mix(in srgb, var(--theme-text) 72%, var(--theme-background));
  &[data-lit="true"] {
    --tag-color: var(--widget-color);
  }
`;

const TagLabel = styled.span`
  padding: 2px 9px;
  border: 1px solid var(--tag-color);
  color: var(--tag-color);
  font-size: calc(12px * var(--text-scale, 1));
  font-weight: 500;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  white-space: nowrap;
  transition: color 0.2s, border-color 0.2s;
`;

const TagValue = styled.span`
  font-size: calc(15px * var(--text-scale, 1));
  font-weight: 500;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  transition: color 0.2s;
  [data-lit="true"] > & {
    color: var(--widget-color);
  }
`;

function HudTagLook({ widget, ctx, theme, onPatch }: EditorProps<HudTag>) {
  return (
    <>
      <PanelSection>
        <h3>HUD tag</h3>
        <TemplateRow label="Label" value={widget.label} onChange={(label) => onPatch({ label: label ?? "" }, "label")} placeholder="e.g. ASSIST" ctx={ctx} binding={widget.value} />
        <ColorRow label="Lit color" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Active" defaultColor={LAMP_COLOR} />
      </PanelSection>
    </>
  );
}

function HudTagData({ widget, ctx, theme, onPatch }: EditorProps<HudTag>) {
  return (
    <>
      <ValueSection title="Value (under the label)" value={widget.value} onChange={(value, field) => onPatch({ value }, field)} ctx={ctx} theme={theme} emptyText="No value line" />
      <LitSection value={widget.lit} onChange={(lit) => onPatch({ lit }, "lit")} ctx={ctx} hint="Optional: the box and value take the lit color." />
    </>
  );
}

/** The game's HUD style: the label in a thin box, the value under it. */
export const hudTagKind = defineKind<HudTag, TagResolved>({
  kind: "hud-tag",
  label: "HUD tag",
  hint: "A boxed label over a value",
  group: "readouts",
  text: "sans",
  size: { w: 1, h: 1 },
  create: () => ({ label: "TAG" }),
  name: (w) => w.label,
  resolve: (w, ctx, o) => ({
    ...base("idle", o, { color: w.color ?? LAMP_COLOR }),
    lit: litBy(w.lit, ctx),
    label: renderTemplate(w.label, ctx, w.value),
    value: boundValue(w.value, ctx)?.text,
  }),
  Renderer: ({ resolved }) => (
    <TagBody alignTo="center" data-lit={resolved.lit}>
      {resolved.label && <TagLabel>{resolved.label}</TagLabel>}
      {resolved.value !== undefined && <TagValue>{resolved.value}</TagValue>}
    </TagBody>
  ),
  LookEditor: HudTagLook,
  DataEditor: HudTagData,
});
