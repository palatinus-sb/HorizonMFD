import styled from "@emotion/styled";
import { iconImage } from "../layout/icons";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { TouchButton } from "../layout/types";
import { PanelSection } from "../editor/controls";
import { ColorRow, PendingField, StateConditionSection, StateLookSection, TemplateHint, TemplateRow } from "../editor/fields";
import { IconField } from "../editor/IconField";
import { Body, Icon, Main, Sub } from "./parts";
import { base, CONTROL_STATES, controlState, defineKind, pendingOn, type EditorProps, type RendererProps, type Resolved } from "./kind";

// The touchscreen button: a rounded, unfilled box with a tinted frame. Held, active and
// processing light the frame and a second line just inside it, in the state's color.

export const TOUCH_BORDER = 3;
export const TOUCH_RADIUS = 8;
/** px between the outer frame and the inner line. */
const INNER_INSET = 3;
const INNER_RADIUS = Math.max(2, TOUCH_RADIUS - TOUCH_BORDER - INNER_INSET);

const STANDBY = themeRef("standby");
const PROCESSING = themeRef("processing");

interface TouchResolved extends Resolved {
  label: string;
  sublabel?: string;
  icon?: TouchButton["icon"];
}

const Frame = styled.span`
  position: absolute;
  inset: 0;
  border: ${TOUCH_BORDER}px solid color-mix(in srgb, var(--widget-color) 55%, var(--theme-background));
  border-radius: ${TOUCH_RADIUS}px;
  pointer-events: none;
  transition: border-color 80ms;

  &[data-on="true"] {
    border-color: var(--widget-color);
  }
  &[data-on="true"]::after {
    content: "";
    position: absolute;
    inset: ${INNER_INSET}px;
    border: ${TOUCH_BORDER}px solid var(--widget-color);
    border-radius: ${INNER_RADIUS}px;
  }
  /* A press that didn't reach the game (the cell's data-rejected). */
  [data-rejected="true"] > & {
    border-color: var(--press-rejected, var(--theme-rejected));
  }
`;

function TouchView({ resolved }: RendererProps<TouchButton, TouchResolved>) {
  return (
    <>
      <Frame data-on={resolved.state !== "idle"} aria-hidden />
      <Body alignTo="center">
        <Icon icon={resolved.icon} />
        {resolved.label && <Main>{resolved.label}</Main>}
        {resolved.sublabel && <Sub>{resolved.sublabel}</Sub>}
      </Body>
    </>
  );
}

function TouchLook({ widget, ctx, theme, onPatch }: EditorProps<TouchButton>) {
  return (
    <>
      <PanelSection>
        <h3>Touch button</h3>
        <TemplateRow label="Label" value={widget.label} onChange={(label) => onPatch({ label: label ?? "" }, "label")} placeholder="e.g. GEAR" ctx={ctx} />
        <TemplateRow label="Second line" value={widget.sublabel} onChange={(sublabel) => onPatch({ sublabel }, "sublabel")} placeholder="e.g. UP" ctx={ctx} />
        <TemplateHint />
        <IconField value={widget.icon} onChange={(icon) => onPatch({ icon }, "icon")} />
        <ColorRow label="Frame" value={widget.color} onChange={(color) => onPatch({ color }, "color")} theme={theme} defaultLabel="Standby" defaultColor={STANDBY} />
        <ColorRow label="Held" value={widget.pressedColor} onChange={(pressedColor) => onPatch({ pressedColor }, "pressedColor")} theme={theme} defaultLabel="As the frame" defaultColor={widget.color ?? STANDBY} />
      </PanelSection>
      <StateLookSection name="active" state={widget.active} defaultLabel="As standby" defaultColor={widget.color ?? STANDBY} ctx={ctx} theme={theme} onChange={(active, field) => onPatch({ active }, `active.${field}`)} />
      <StateLookSection name="processing" state={widget.processing} defaultLabel="Processing" defaultColor={PROCESSING} ctx={ctx} theme={theme} onChange={(processing, field) => onPatch({ processing }, `processing.${field}`)} />
    </>
  );
}

function TouchData({ widget, ctx, onPatch }: EditorProps<TouchButton>) {
  return (
    <>
      <StateConditionSection name="active" hint="Optional: shows an in-game state, e.g. gear down or lights on." state={widget.active} ctx={ctx} onChange={(active, field) => onPatch({ active }, `active.${field}`)} />
      <StateConditionSection
        name="processing"
        hint="Checked first, e.g. the gear moving or the quantum drive spooling."
        state={widget.processing}
        ctx={ctx}
        onChange={(processing, field) => onPatch({ processing }, `processing.${field}`)}
      />
      <PendingField value={widget.pendingTimeoutMs} onChange={(pendingTimeoutMs) => onPatch({ pendingTimeoutMs }, "pendingTimeoutMs")} />
    </>
  );
}

/** A touchscreen button that presses keys; it can also show an in-game state (active, processing). */
export const touchButtonKind = defineKind<TouchButton, TouchResolved>({
  kind: "touch-button",
  label: "Touch button",
  hint: "Presses keys; can show an in-game state",
  group: "controls",
  text: "sans",
  size: { w: 1, h: 1 },
  required: { label: "" },
  create: () => ({ label: "BUTTON" }),
  name: (w) => w.label,
  resolve: (w, ctx, o) => {
    const state = controlState(w.processing?.when, w.active?.when, ctx, o);
    const look = state === "active" ? w.active : state === "processing" ? w.processing : undefined;
    const standby = w.color ?? STANDBY;
    const color = look?.color ?? (state === "processing" ? PROCESSING : state === "pressed" ? (w.pressedColor ?? standby) : standby);
    const label = look?.label ?? w.label;
    const sublabel = look?.sublabel ?? w.sublabel;
    return {
      ...base(state, o, { color, animation: look?.animation ?? "none" }),
      label: renderTemplate(label, ctx),
      sublabel: sublabel === undefined ? undefined : renderTemplate(sublabel, ctx),
      icon: w.icon,
    };
  },
  Renderer: TouchView,
  LookEditor: TouchLook,
  DataEditor: TouchData,
  states: CONTROL_STATES,
  control: true,
  pending: pendingOn<TouchButton>((w) => [w.processing?.when, w.active?.when], (w) => w.pendingTimeoutMs),
  images: (w) => {
    const image = iconImage(w.icon);
    return image ? [image] : [];
  },
});
