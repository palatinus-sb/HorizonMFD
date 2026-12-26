import { keyframes } from "@emotion/react";
import styled from "@emotion/styled";
import type { CSSProperties } from "react";
import { annunciatorFor, type Annunciator as Level } from "../layout/annunciator";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { Annunciator } from "../layout/types";
import { readValue } from "../layout/values";
import { Hint, PanelSection } from "../editor/controls";
import { ColorRow, TemplateRow } from "../editor/fields";
import { ValueRefField } from "../editor/ValueRefField";
import { base, defineKind, type EditorProps, type Resolved } from "./kind";
import { fitPx, fitText } from "./parts";

interface AnnunciatorResolved extends Resolved {
  level: Level;
  label: string;
  sublabel?: string;
}

/** The colors when the widget doesn't set them. */
export const ANNUNCIATOR_DEFAULTS = {
  nominal: themeRef("standby"),
  caution: themeRef("processing"),
  warning: themeRef("rejected"),
} as const;

const DARK = "color-mix(in srgb, var(--theme-background) 70%, black)";

/** Flashing alternates with the off look (no frame, no fill, dim text), twice a second. */
const flash = keyframes`
  50% {
    border-color: transparent;
    background: transparent;
    color: var(--theme-muted);
    opacity: 0.75;
  }
`;

const Plate = styled.div`
  position: absolute;
  inset: ${fitPx(4)};
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: ${fitPx(2)};
  box-sizing: border-box;
  padding: ${fitPx(2)} ${fitPx(6)};
  overflow: hidden;
  border: 2px solid transparent;
  border-radius: 6px;
  color: var(--theme-muted);
  text-align: center;
  letter-spacing: 0.06em;
  line-height: 1.1;
  transition: background 0.15s, border-color 0.15s, color 0.15s;

  & > span:first-of-type {
    font-size: ${fitText(15)};
    font-weight: 600;
  }
  & > span + span {
    font-size: ${fitText(11)};
    opacity: 0.85;
  }
  &[data-level="off"] {
    opacity: 0.75;
  }
  &[data-level="nominal"] {
    border-color: var(--nominal);
    background: ${DARK};
    color: var(--theme-text);
  }
  &[data-level="caution"] {
    border-color: var(--caution);
    background: color-mix(in srgb, var(--caution) 14%, ${DARK});
    color: color-mix(in srgb, var(--caution) 85%, white);
  }
  &[data-level="warning"] {
    border-color: color-mix(in srgb, var(--warning) 70%, white);
    background: color-mix(in srgb, var(--warning) 62%, black);
    color: white;
  }
  &[data-flashing="true"] {
    animation: ${flash} 0.5s steps(1) infinite;
  }
`;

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

/**
 * The game's MFD annunciator (PWR, WPN, SHLD…): off is dim text, nominal a dark plate in the
 * theme's primary outline, caution amber, warning a filled red plate. Flashing levels alternate
 * with off.
 */
export const annunciatorKind = defineKind<Annunciator, AnnunciatorResolved>({
  kind: "annunciator",
  label: "Annunciator",
  hint: "Master warning / caution",
  group: "readouts",
  text: "sans",
  size: { w: 1, h: 1 },
  required: { label: "" },
  create: () => ({ label: "PWR" }),
  name: (w) => w.label,
  resolve: (w, ctx, o) => ({
    ...base("idle", o),
    level: annunciatorFor(w.source ? readValue(ctx, w.source).value : undefined),
    label: renderTemplate(w.label, ctx, undefined, true),
    sublabel: w.sublabel === undefined ? undefined : renderTemplate(w.sublabel, ctx, undefined, true),
  }),
  Renderer: ({ widget, resolved }) => {
    const colors = {
      "--nominal": widget.nominal ?? ANNUNCIATOR_DEFAULTS.nominal,
      "--caution": widget.caution ?? ANNUNCIATOR_DEFAULTS.caution,
      "--warning": widget.warning ?? ANNUNCIATOR_DEFAULTS.warning,
    } as CSSProperties;
    return (
      <Plate data-level={resolved.level.level} data-flashing={resolved.level.flashing} style={colors}>
        <span>{resolved.label}</span>
        {resolved.sublabel && <span>{resolved.sublabel}</span>}
      </Plate>
    );
  },
  LookEditor: AnnunciatorLook,
  DataEditor: AnnunciatorData,
});
