import styled from "@emotion/styled";
import { iconImage } from "../layout/icons";
import { themeRef } from "../layout/theme";
import type { IconLamp } from "../layout/types";
import { PanelSection } from "../editor/controls";
import { ColorRow, TemplateRow } from "../editor/fields";
import { IconField } from "../editor/IconField";
import { Body, Icon, Main, Sub } from "./parts";
import { glow, LAMP_COLOR, LampUnlitSection, lampVars, LitSection, resolveLamp, type LampResolved } from "./edgeLamp";
import { defineKind, LAMP_STATE_LABELS, LAMP_STATES, type EditorProps } from "./kind";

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

function IconLampLook({ widget, ctx, theme, onPatch }: EditorProps<IconLamp>) {
  return (
    <>
      <PanelSection>
        <h3>Icon lamp</h3>
        <IconField value={widget.icon} onChange={(icon) => onPatch({ icon }, "icon")} />
        <TemplateRow label="Label" value={widget.label} onChange={(label) => onPatch({ label }, "label")} placeholder="optional" ctx={ctx} />
        <TemplateRow label="Second line" value={widget.sublabel} onChange={(sublabel) => onPatch({ sublabel }, "sublabel")} placeholder="optional" ctx={ctx} />
        <ColorRow label="Lit color" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Active" defaultColor={LAMP_COLOR} />
      </PanelSection>
      <LampUnlitSection widget={widget} onPatch={onPatch} ctx={ctx} theme={theme} defaultLabel="Dim text" defaultColor={themeRef("muted")} />
    </>
  );
}

function IconLampData({ widget, ctx, onPatch }: EditorProps<IconLamp>) {
  return <LitSection value={widget.lit} onChange={(lit) => onPatch({ lit }, "lit")} ctx={ctx} />;
}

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
  LookEditor: IconLampLook,
  DataEditor: IconLampData,
  images: (w) => {
    const image = iconImage(w.icon);
    return image ? [image] : [];
  },
});
