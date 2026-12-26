import styled from "@emotion/styled";
import type { HudTag } from "../layout/types";
import { Body, fitPx, fitText } from "./parts";
import { lampVars, resolveLamp, type LampResolved } from "./edgeLamp";
import { defineKind, LAMP_STATE_LABELS, LAMP_STATES } from "./kind";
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
  white-space: nowrap;
  transition: color 0.2s, border-color 0.2s;
`;

const TagValue = styled.span`
  font-size: ${fitText(15)};
  font-weight: 500;
  letter-spacing: 0.08em;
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

/** The game's HUD style: the label in a thin box, the value under it. */
export const hudTagKind = defineKind<HudTag, TagResolved>({
  kind: "hud-tag",
  label: "HUD tag",
  hint: "A boxed label over a value",
  group: "readouts",
  text: "sans",
  size: { w: 1, h: 1 },
  required: { label: "" },
  create: () => ({ label: "TAG" }),
  name: (w) => w.label,
  resolve: (w, ctx, o) => ({
    ...resolveLamp(w, ctx, o, w.value, true),
    value: boundValue(w.value, ctx, true)?.text,
  }),
  states: LAMP_STATES,
  stateLabels: LAMP_STATE_LABELS,
  Renderer: ({ resolved }) => (
    <TagBody alignTo="center" data-lit={resolved.lit} style={lampVars(resolved)}>
      {resolved.label && <TagLabel>{resolved.label}</TagLabel>}
      {resolved.value !== undefined && <TagValue>{resolved.value}</TagValue>}
    </TagBody>
  ),
});
