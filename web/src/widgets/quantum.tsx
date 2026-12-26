import { keyframes } from "@emotion/react";
import styled from "@emotion/styled";
import { useEffect, useState } from "react";
import { formatDistance, formatDuration } from "../layout/format";
import { jumpOf, masterModeOf, messageOf, quantumOf, type Jump, type QuantumReading } from "../layout/quantum";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { QuantumPhase, QuantumTravel, ValueRef, WidgetState } from "../layout/types";
import { readValue } from "../layout/values";
import { CheckField, Hint, PanelSection, Row, TextField } from "../editor/controls";
import { ColorRow, TemplateRow } from "../editor/fields";
import { withPatch } from "../editor/ops";
import { ValueRefField } from "../editor/ValueRefField";
import { base, defineKind, type EditorProps, type RendererProps, type Resolved } from "./kind";
import { fitPx, fitText } from "./parts";
import { Rings, type Arc, type RingLine } from "./ring";
import { useThrottled } from "./useThrottled";

// The quantum drive as two opposite quadrants of a ring, both filling from the bottom up: the
// calibration on the left, the spool on the right, around what the drive is doing (spooling,
// online, calibrating, ready). Ready to jump, both flash; while traveling they stay lit, and a bar fills as the
// distance runs down, between the ETA and the distance left and destination.

const NUMBER_INTERVAL_MS = 200;
const GLIDE_MS = 150;

/** Left quadrant, clockwise from bottom-left to top-left: fills upward. */
const CALIBRATION_ARC = { from: 225, to: 315 };
/** Right quadrant, clockwise from top-right to bottom-right: filled from its end, so upward too. */
const SPOOL_ARC = { from: 45, to: 135, reverse: true };

export const DEFAULT_SOURCE: ValueRef = { section: "vehicle", path: "state.quantum_travel" };

export const PHASE_LABELS: Record<QuantumPhase, string> = {
  off: "OFFLINE",
  idle: "STANDBY",
  spooling: "SPOOLING",
  online: "ONLINE",
  calibrating: "CALIBRATING",
  ready: "READY",
  traveling: "ETA",
  cooldown: "COOLDOWN",
};

const PHASE_NAMES: Record<QuantumPhase, string> = {
  off: "Offline",
  idle: "Standby",
  spooling: "Spooling",
  online: "Online",
  calibrating: "Calibrating",
  ready: "Ready",
  traveling: "Traveling",
  cooldown: "Cooldown",
};

/** The cell's state per phase: the editor previews idle, calibrating (processing) and traveling (active). */
const PHASE_STATE: Record<QuantumPhase, WidgetState> = {
  off: "idle",
  idle: "idle",
  spooling: "processing",
  online: "processing",
  calibrating: "processing",
  ready: "processing",
  traveling: "active",
  cooldown: "idle",
};

/** What the editor's preview shows for each state. */
const PREVIEW: Partial<Record<WidgetState, QuantumReading>> = {
  idle: { phase: "idle", spool: 0, calibration: 0 },
  processing: { phase: "calibrating", spool: 1, calibration: 0.6 },
  active: { phase: "traveling", spool: 1, calibration: 1, eta: 102, distance: 1.24e9, destination: "Destination" },
};

interface QuantumResolved extends Resolved {
  phase: QuantumPhase;
  title?: string;
  phaseText: string;
  /** The big line: the spool or calibration while they run, the ETA while traveling. */
  value?: string;
  distance?: number;
  destination?: string;
  spool: number;
  calibration: number;
  /** The preview's progress while traveling (the viewer works it out from the distance). */
  travelFraction?: number;
  /** The field it reads, to remember its jump by; none for the editor's previews. */
  jumpKey?: string;
}

/** Ready to jump: the arcs fade down and back, the text stays steady. */
const flash = keyframes`
  50% { opacity: 0.35; }
`;

/** The space around the ring: 8–16 px, less only in a single small cell, where the ring needs the room. */
const PADDING = "clamp(4px, 7cqmin, 16px)";

const Box = styled.div`
  position: absolute;
  inset: ${PADDING};
  color: var(--widget-color);
  transition: color 0.2s;

  &[data-phase="ready"] path[data-fill] {
    animation: ${flash} 1.4s ease-in-out infinite;
  }
`;

/**
 * The ring's diameter, in its cell (the size container) less the padding. The quadrants only reach
 * 70 % of its height (the top and bottom stay empty), so a wide cell takes a ring up to 1 / 0.72 of
 * its height.
 */
const RING = `min(100cqw - 2 * ${PADDING}, (100cqh - 2 * ${PADDING}) * 1.39)`;

/** The ring's box, centered: as wide as the ring, and no taller than the cell. */
const Dial = styled.div`
  position: absolute;
  inset: 0;
  margin: auto;
  width: ${RING};
  height: min(100%, ${RING});
`;

/**
 * A text size of `px` like the other kinds' (fitText: by the grid cell and the layout's font size, not
 * the ring's), but never over `share` % of the ring, so every line fits a small one.
 */
const ringText = (px: number, share: number) => `min(${fitText(px)}, ${RING} * ${share / 100})`;

/** The text column, as wide as the ring's inside and as tall as its box: the quadrants leave the top and bottom open. */
const Center = styled.div`
  position: absolute;
  inset: 0;
  width: 80%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: ${fitPx(1)};
  overflow: hidden;
  line-height: 1.1;
  text-align: center;
`;

const Title = styled.span`
  font-size: ${ringText(12, 9)};
  letter-spacing: 0.1em;
  color: var(--theme-muted);
`;

const PhaseText = styled.span`
  font-size: ${ringText(15, 10)};
  font-weight: 600;
  letter-spacing: 0.1em;
`;

const Value = styled.span`
  font-size: ${ringText(28, 20)};
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--theme-text);
  white-space: nowrap;
`;

/** The distance and destination: the base text size (a button's or a medium label's), in the text color. */
const Detail = styled.span`
  /* Low in the ring, where the quadrants close in. */
  max-width: 74%;
  font-size: ${ringText(15, 11)};
  color: var(--theme-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/** The ETA's label and time on one line; a time (or a label) too long for it goes on the next. */
const EtaLine = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: center;
  column-gap: ${fitPx(5)};
  max-width: 100%;
`;

/** The travel's progress, under the ETA. */
const Bar = styled.div`
  position: relative;
  flex: none;
  width: 70%;
  height: ${fitPx(5)};
  margin: ${fitPx(2)} 0;
  overflow: hidden;

  &::before {
    content: "";
    position: absolute;
    inset: 0;
    background: var(--widget-color);
    opacity: 0.25;
  }
`;

const BarFill = styled.div`
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--widget-color);
  transition: width ${GLIDE_MS}ms linear;
`;

/** The jumps under way, by the field they're read from: a widget that comes back mid-jump (another page, hiddenWhen) goes on from here. */
const jumps = new Map<string, { jump: Jump; since: number }>();

/** A jump that began longer ago is over, also when no widget was there to see it end: longer than any takes, ms. */
const JUMP_MAX_AGE = 20 * 60_000;

function rememberedJump(key: string | undefined): Jump | undefined {
  const known = key === undefined ? undefined : jumps.get(key);
  return known && Date.now() - known.since < JUMP_MAX_AGE ? known.jump : undefined;
}

/**
 * How far the travel is: 1 − distance left / the most seen since it began. The game doesn't send
 * the whole distance, so it's remembered while traveling (state adjusted during render, as React
 * allows for values derived from props), and past the widget in `jumps`.
 */
function useTravelFraction({ phase, distance, destination, jumpKey }: QuantumResolved): number {
  const [known, setKnown] = useState<Jump | undefined>(() => rememberedJump(jumpKey));
  const traveling = phase === "traveling";
  const jump = !traveling ? undefined : distance === undefined ? known : jumpOf(known, distance, destination);
  if (jump !== known) setKnown(jump);
  useEffect(() => {
    if (jumpKey === undefined) return;
    if (jump) jumps.set(jumpKey, { jump, since: Date.now() });
    else if (!traveling) jumps.delete(jumpKey);
  }, [jumpKey, jump, traveling]);
  return jump && jump.start > 0 && distance !== undefined ? Math.min(1, Math.max(0, 1 - distance / jump.start)) : 0;
}

const readyColor = (w: QuantumTravel) => w.readyColor ?? themeRef("success");

function ringsFor(r: QuantumResolved, w: QuantumTravel): RingLine[] {
  const line = (track: number, arcs: Arc[]): RingLine[] => [{ radius: 48, width: 3, track, arcs }];
  switch (r.phase) {
    case "traveling":
      // Full, as when ready to jump, but steady.
      return line(0.2, [
        { ...CALIBRATION_ARC, fraction: 1, color: readyColor(w) },
        { ...SPOOL_ARC, fraction: 1, color: readyColor(w) },
      ]);
    case "cooldown":
      return line(0.5, [CALIBRATION_ARC, SPOOL_ARC]);
    case "off":
      return line(0.2, [CALIBRATION_ARC, SPOOL_ARC]);
    default:
      return line(0.2, [
        { ...CALIBRATION_ARC, fraction: r.calibration },
        { ...SPOOL_ARC, fraction: r.spool },
      ]);
  }
}

function QuantumView({ widget, resolved }: RendererProps<QuantumTravel, QuantumResolved>) {
  const value = useThrottled(resolved.value, NUMBER_INTERVAL_MS);
  const travel = useTravelFraction(resolved);
  const traveling = resolved.phase === "traveling";
  const progress = resolved.travelFraction ?? travel;
  return (
    <Box data-phase={resolved.phase}>
      <Dial>
        <Rings lines={ringsFor(resolved, widget)} cover />
        <Center>
          {resolved.title && <Title>{resolved.title}</Title>}
          {traveling ? (
            <EtaLine>
              <PhaseText>{resolved.phaseText}</PhaseText>
              {value && <Value>{value}</Value>}
            </EtaLine>
          ) : (
            <>
              <PhaseText>{resolved.phaseText}</PhaseText>
              {value && <Value>{value}</Value>}
            </>
          )}
          {traveling && (
            <Bar role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
              <BarFill style={{ width: `${progress * 100}%` }} />
            </Bar>
          )}
          {traveling && widget.showDistance !== false && resolved.distance !== undefined && <Detail>{formatDistance(resolved.distance)}</Detail>}
          {traveling && widget.showDestination !== false && resolved.destination && <Detail>{resolved.destination}</Detail>}
        </Center>
      </Dial>
    </Box>
  );
}

const PHASES = Object.keys(PHASE_LABELS) as QuantumPhase[];

function QuantumLook({ widget, ctx, theme, onPatch }: EditorProps<QuantumTravel>) {
  const setPhaseLabel = (phase: QuantumPhase, text: string | undefined) => {
    const next = withPatch(widget.phaseLabels ?? {}, { [phase]: text });
    onPatch({ phaseLabels: Object.keys(next).length > 0 ? next : undefined }, `phaseLabels.${phase}`);
  };
  return (
    <>
      <PanelSection>
        <h3>Quantum travel</h3>
        <TemplateRow label="Title" value={widget.label} onChange={(label) => onPatch({ label }, "label")} placeholder="optional, e.g. QT" ctx={ctx} maxLength={24} />
        <CheckField checked={widget.showDistance !== false} onChange={(on) => onPatch({ showDistance: on ? undefined : false }, "showDistance")} label="Distance left while traveling" />
        <CheckField checked={widget.showDestination !== false} onChange={(on) => onPatch({ showDestination: on ? undefined : false }, "showDestination")} label="Destination while traveling" />
      </PanelSection>
      <PanelSection>
        <h3>Phase texts</h3>
        {PHASES.map((phase) => (
          <Row key={phase} label={PHASE_NAMES[phase]}>
            {(id) => <TextField id={id} value={widget.phaseLabels?.[phase]} onChange={(text) => setPhaseLabel(phase, text)} placeholder={PHASE_LABELS[phase]} maxLength={16} />}
          </Row>
        ))}
      </PanelSection>
      <PanelSection>
        <h3>Colors</h3>
        <ColorRow label="Spooling / calibrating" value={widget.alignColor} onChange={(alignColor) => onPatch({ alignColor }, "alignColor")} theme={theme} defaultLabel="Standby" defaultColor={themeRef("standby")} />
        <ColorRow label="Ready" value={widget.readyColor} onChange={(readyColor) => onPatch({ readyColor }, "readyColor")} theme={theme} defaultLabel="Available" defaultColor={themeRef("success")} />
        <ColorRow label="Traveling" value={widget.travelColor} onChange={(travelColor) => onPatch({ travelColor }, "travelColor")} theme={theme} defaultLabel="Standby" defaultColor={themeRef("standby")} />
        <ColorRow label="Cooldown" value={widget.cooldownColor} onChange={(cooldownColor) => onPatch({ cooldownColor }, "cooldownColor")} theme={theme} defaultLabel="Not sent" defaultColor={themeRef("rejected")} />
        <Hint>The arcs keep the ready color while traveling; the traveling color is for the ETA's label and the progress bar.</Hint>
      </PanelSection>
    </>
  );
}

function QuantumData({ widget, ctx, onPatch }: EditorProps<QuantumTravel>) {
  const source = widget.source ?? DEFAULT_SOURCE;
  const stateField = { ...source, path: source.path ? `${source.path}.state` : "state" };
  const onField = (ref: ValueRef | undefined) => {
    const next = ref ? messageOf(ref) : undefined;
    onPatch({ source: next && (next.section !== DEFAULT_SOURCE.section || next.path !== DEFAULT_SOURCE.path) ? next : undefined }, "source");
  };
  return (
    <PanelSection>
      <h3>Reads</h3>
      <ValueRefField value={stateField} onChange={onField} sections={ctx.sections} emptyText="Choose the quantum travel state" />
      <Hint>
        The quantum drive's state field: vehicle › state.quantum_travel.state. The widget reads the spool, calibration, ETA, distance and destination next to it, and shows offline in SCM or stealth mode (state.master_mode). Removing it goes back to that default.
      </Hint>
    </PanelSection>
  );
}

function phaseColor(w: QuantumTravel, phase: QuantumPhase): string {
  switch (phase) {
    case "spooling":
    case "online":
    case "calibrating":
      return w.alignColor ?? themeRef("standby");
    case "ready":
      return readyColor(w);
    case "traveling":
      return w.travelColor ?? themeRef("standby");
    case "cooldown":
      return w.cooldownColor ?? themeRef("rejected");
    default:
      return themeRef("muted");
  }
}

function valueFor(q: QuantumReading): string | undefined {
  if (q.phase === "spooling") return `${Math.round(q.spool * 100)}%`;
  if (q.phase === "calibrating") return `${Math.round(q.calibration * 100)}%`;
  if (q.phase === "traveling") return formatDuration(q.eta);
  return undefined;
}

/** The quantum drive: spool and calibration, then the ETA. */
export const quantumKind = defineKind<QuantumTravel, QuantumResolved>({
  kind: "quantum",
  label: "Quantum travel",
  hint: "Spool, calibration and the jump's ETA",
  group: "status",
  text: "sans",
  size: { w: 2, h: 2 },
  square: false,
  create: () => ({ label: "QT" }),
  name: (w) => w.label ?? "Quantum travel",
  resolve: (w, ctx, o) => {
    const preview = o.forced ? PREVIEW[o.forced] : undefined;
    const source = w.source ?? DEFAULT_SOURCE;
    const q = preview ?? quantumOf(readValue(ctx, source).value, readValue(ctx, masterModeOf(source)).value) ?? { phase: "off" as const, spool: 0, calibration: 0 };
    return {
      ...base(PHASE_STATE[q.phase], o, { color: phaseColor(w, q.phase), animation: "none" }),
      phase: q.phase,
      title: w.label === undefined ? undefined : renderTemplate(w.label, ctx, undefined, true),
      phaseText: (w.phaseLabels?.[q.phase] ?? PHASE_LABELS[q.phase]).toUpperCase(),
      value: valueFor(q),
      distance: q.distance,
      destination: q.destination,
      spool: q.spool,
      calibration: q.calibration,
      travelFraction: preview?.phase === "traveling" ? 0.4 : undefined,
      jumpKey: o.forced ? undefined : `${source.section}.${source.path}`,
    };
  },
  states: ["idle", "processing", "active"],
  stateLabels: { idle: "Standby", processing: "Calibrating", active: "Traveling" },
  Renderer: QuantumView,
  LookEditor: QuantumLook,
  DataEditor: QuantumData,
});
