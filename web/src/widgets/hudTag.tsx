import styled from "@emotion/styled";
import { themeRef } from "../layout/theme";
import type { HudTag } from "../layout/types";
import { PanelSection } from "../editor/controls";
import { ColorRow, TemplateRow, ValueSection } from "../editor/fields";
import { Body, fitPx, fitText } from "./parts";
import { LAMP_COLOR, LampUnlitSection, lampVars, LitSection, resolveLamp, type LampResolved } from "./edgeLamp";
import { defineKind, LAMP_STATE_LABELS, LAMP_STATES, type EditorProps } from "./kind";
import { boundValue } from "./value";

interface TagResolved extends LampResolved {
  value?: string;
}

const TagBody = styled(Body)`
  gap: ${fitPx(5)};
  --tag-color: var(--unlit-color, color-mix(in srgb, var(--theme-text) 72%, var(--theme-background)));
  &[data-lit="true"] {
    --tag-color: var(--widget-color);
  }
`;

const TagLabel = styled.span`
  padding: ${fitPx(2)} ${fitPx(9)};
  border: 1px solid var(--tag-color);
  color: var(--tag-color);
  font-size: ${fitText(12)};
  font-weight: 500;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  white-space: nowrap;
  transition: color 0.2s, border-color 0.2s;
`;

const TagValue = styled.span`
  font-size: ${fitText(15)};
  font-weight: 500;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  transition: color 0.2s;
  [data-lit="true"] > & {
    color: var(--widget-color);
  }
  [data-lit="false"] > & {
    color: var(--unlit-color, inherit);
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
      <LampUnlitSection widget={widget} onPatch={onPatch} ctx={ctx} theme={theme} sublabel={false} defaultLabel="Text" defaultColor={themeRef("text")} />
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
    ...resolveLamp(w, ctx, o, w.value),
    value: boundValue(w.value, ctx)?.text,
  }),
  states: LAMP_STATES,
  stateLabels: LAMP_STATE_LABELS,
  Renderer: ({ resolved }) => (
    <TagBody alignTo="center" data-lit={resolved.lit} style={lampVars(resolved)}>
      {resolved.label && <TagLabel>{resolved.label}</TagLabel>}
      {resolved.value !== undefined && <TagValue>{resolved.value}</TagValue>}
    </TagBody>
  ),
  LookEditor: HudTagLook,
  DataEditor: HudTagData,
});
