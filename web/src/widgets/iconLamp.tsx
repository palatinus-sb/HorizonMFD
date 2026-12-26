import styled from "@emotion/styled";
import { iconImages } from "../layout/icons";
import type { IconLamp } from "../layout/types";
import { Body, Icon, Main, Sub } from "./parts";
import { glow, lampVars, resolveLamp, type LampResolved } from "./edgeLamp";
import { defineKind, LAMP_STATE_LABELS, LAMP_STATES } from "./kind";

const IconBody = styled(Body)`
  & img {
    transition: filter 0.2s, opacity 0.2s;
  }
  &[data-lit="false"] img {
    filter: grayscale(1) brightness(0.8);
    opacity: 0.45;
  }
  &[data-lit="true"] img {
    filter: drop-shadow(${glow(6)});
  }
  /* A built-in glyph is drawn in a color: dim like the text when unlit, the lit color with a glow when lit. */
  & > [data-glyph] {
    transition: color 0.2s, filter 0.2s;
  }
  &[data-lit="false"] > [data-glyph] {
    color: var(--unlit-color, var(--theme-muted));
  }
  &[data-lit="true"] > [data-glyph] {
    color: var(--widget-color);
    filter: drop-shadow(${glow(6)});
  }
  &[data-lit="false"] > span {
    color: var(--unlit-color, var(--theme-muted));
  }
  /* The second line (a glyph is a span too, so the label after it doesn't count). */
  &[data-lit="false"][data-unlit-color="true"] > span:not([data-glyph]) + span {
    color: color-mix(in srgb, var(--unlit-color) 65%, white);
  }
  &[data-lit="true"] > span:not([data-glyph]) + span {
    color: color-mix(in srgb, var(--widget-color) 65%, white);
  }
`;

/** An icon: grey and dim when off, in full color with a glow when lit. */
export const iconLampKind = defineKind<IconLamp, LampResolved>({
  kind: "icon-lamp",
  label: "Icon lamp",
  hint: "An icon that lights up",
  group: "readouts",
  text: "sans",
  size: { w: 1, h: 1 },
  create: () => ({}),
  name: (w) => w.label,
  resolve: (w, ctx, o) => resolveLamp(w, ctx, o),
  states: LAMP_STATES,
  stateLabels: LAMP_STATE_LABELS,
  Renderer: ({ widget, resolved }) => (
    <IconBody alignTo="center" data-lit={resolved.lit} data-unlit-color={resolved.unlitColor !== undefined} style={lampVars(resolved)}>
      <Icon icon={widget.icon} />
      {resolved.label && <Main>{resolved.label}</Main>}
      {resolved.sublabel && <Sub>{resolved.sublabel}</Sub>}
    </IconBody>
  ),
  images: iconImages,
});
