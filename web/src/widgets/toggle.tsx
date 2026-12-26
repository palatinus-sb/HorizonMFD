import { keyframes } from "@emotion/react";
import styled from "@emotion/styled";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { Toggle } from "../layout/types";
import { CheckField, PanelSection, Row, SelectField, type Option } from "../editor/controls";
import { ColorRow, ConditionSection, PendingField, TemplateHint, TemplateRow } from "../editor/fields";
import { base, controlState, defineKind, litBy, pendingOn, type EditorProps, type RendererProps, type Resolved } from "./kind";
import { fitPx, fitText } from "./parts";

// The RSI toggle, after the game's menus: a rounded box with a small square that sits at the
// left in red while off and slides to the right in white when on. A press sends the
// widget's keys; the "on" condition says what the game did. Only the square shows processing, and a
// press has no look of its own.

const ON = themeRef("text");
const OFF = themeRef("rejected");
const PROCESSING = themeRef("processing");

interface ToggleResolved extends Resolved {
  on: boolean;
  label: string;
}

const pulse = keyframes`
  50% { opacity: 0.35; }
`;

const Body = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  gap: ${fitPx(8)};
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  padding: ${fitPx(4)} ${fitPx(6)};
  overflow: hidden;

  &[data-side="left"] {
    flex-direction: row-reverse;
  }
  &[data-side="above"] {
    flex-direction: column-reverse;
    gap: ${fitPx(4)};
  }
  &[data-side="below"] {
    flex-direction: column;
    gap: ${fitPx(4)};
  }
  &[data-side="above"] > span,
  &[data-side="below"] > span {
    max-width: 100%;
    text-align: center;
  }
  &[data-spread="true"] {
    justify-content: space-between;
  }
`;

/** The box, a little more than twice as wide as tall; the knob slides inside it. */
const Box = styled.span`
  position: relative;
  flex: none;
  box-sizing: border-box;
  width: ${fitPx(46)};
  height: ${fitPx(20)};
  border: ${fitPx(1.6)} solid color-mix(in srgb, var(--theme-text) 70%, var(--theme-background));
  border-radius: ${fitPx(5)};
  background: color-mix(in srgb, var(--theme-background) 85%, black);
`;

const Knob = styled.span`
  position: absolute;
  top: 50%;
  left: ${fitPx(3)};
  width: ${fitPx(11)};
  height: ${fitPx(11)};
  border-radius: ${fitPx(1.5)};
  background: var(--widget-color);
  box-shadow: 0 0 ${fitPx(4)} color-mix(in srgb, var(--widget-color) 60%, transparent);
  transform: translate(0, -50%);
  transition: left 0.15s ease-out, background 0.15s;

  &[data-on="true"] {
    left: calc(100% - ${fitPx(3)} - ${fitPx(11)});
  }
  &[data-processing="true"] {
    animation: ${pulse} 1.2s ease-in-out infinite;
  }
`;

const Text = styled.span`
  min-width: 0;
  font-size: ${fitText(14)};
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--theme-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

function ToggleView({ widget, resolved }: RendererProps<Toggle, ToggleResolved>) {
  return (
    <Body data-side={widget.labelSide ?? "right"} data-spread={widget.spread === true}>
      <Box aria-hidden>
        <Knob data-on={resolved.on} data-processing={resolved.state === "processing"} />
      </Box>
      {resolved.label && <Text>{resolved.label}</Text>}
    </Body>
  );
}

type Side = NonNullable<Toggle["labelSide"]>;

const SIDES: Option<Side>[] = [
  { value: "right", label: "Right of the box" },
  { value: "left", label: "Left of the box" },
  { value: "above", label: "Above the box" },
  { value: "below", label: "Below the box" },
];

function ToggleLook({ widget, ctx, theme, onPatch }: EditorProps<Toggle>) {
  return (
    <PanelSection>
      <h3>Toggle</h3>
      <TemplateRow label="Label" value={widget.label} onChange={(label) => onPatch({ label }, "label")} placeholder="optional, e.g. LIGHTS" ctx={ctx} />
      <TemplateHint />
      <Row label="Label side">{(id) => <SelectField id={id} value={widget.labelSide ?? "right"} options={SIDES} onChange={(side) => onPatch({ labelSide: side === "right" ? undefined : side }, "labelSide")} />}</Row>
      <CheckField checked={widget.spread === true} onChange={(on) => onPatch({ spread: on || undefined }, "spread")} label="Label and box at opposite edges (else together in the middle)" />
      <ColorRow label="On" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Text" defaultColor={ON} />
      <ColorRow label="Off" value={widget.offColor} onChange={(offColor) => onPatch({ offColor }, "offColor")} theme={theme} defaultLabel="Not sent" defaultColor={OFF} />
    </PanelSection>
  );
}

function ToggleData({ widget, ctx, onPatch }: EditorProps<Toggle>) {
  return (
    <>
      <ConditionSection
        title="On when"
        hint="Shows what the game says, e.g. lights on or gear down."
        value={widget.on}
        onChange={(on) => onPatch({ on }, "on")}
        ctx={ctx}
        emptyText="Never on. Choose a field to turn it on when…"
      />
      <ConditionSection
        title="Processing when"
        hint="Checked first, e.g. the gear moving. The square pulses."
        value={widget.processing}
        onChange={(processing) => onPatch({ processing }, "processing")}
        ctx={ctx}
        emptyText="Never processing by a condition. Choose a field to make it processing when…"
      />
      <PendingField value={widget.pendingTimeoutMs} onChange={(pendingTimeoutMs) => onPatch({ pendingTimeoutMs }, "pendingTimeoutMs")} />
    </>
  );
}

/** An RSI toggle: presses keys, and shows on by a condition. */
export const toggleKind = defineKind<Toggle, ToggleResolved>({
  kind: "toggle",
  label: "Toggle",
  hint: "Presses keys; on by an in-game state",
  group: "controls",
  text: "sans",
  size: { w: 1, h: 1 },
  square: false,
  create: () => ({ label: "OPTION" }),
  name: (w) => w.label,
  resolve: (w, ctx, o) => {
    const state = controlState(w.processing, w.on, ctx, { ...o, pressed: false });
    // The editor's preview turns it on for "active"; otherwise the game says, pressed or not.
    const on = o.forced ? o.forced === "active" : litBy(w.on, ctx);
    const color = state === "processing" ? PROCESSING : on ? (w.color ?? ON) : (w.offColor ?? OFF);
    return {
      ...base(state, o, { color }),
      on,
      label: w.label === undefined ? "" : renderTemplate(w.label, ctx),
    };
  },
  Renderer: ToggleView,
  LookEditor: ToggleLook,
  DataEditor: ToggleData,
  states: ["idle", "active", "processing"],
  stateLabels: { idle: "Off", active: "On" },
  control: true,
  pressFeedback: false,
  // The same conditions, in the same order, as controlState signs a pending press with.
  pending: pendingOn<Toggle>((w) => [w.processing, w.on], (w) => w.pendingTimeoutMs),
});
