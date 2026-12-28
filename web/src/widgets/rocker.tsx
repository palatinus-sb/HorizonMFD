import { keyframes } from "@emotion/react";
import styled from "@emotion/styled";
import type { CSSProperties } from "react";
import { renderTemplate } from "../layout/template";
import type { Rocker, RockerSwitch, WidgetState } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { rockerVariants } from "./gameActionPresets";
import { ACTIVE, base, CONTROL_STATES, controlState, defineKind, isPendingOver, signatureOf, PROCESSING, STANDBY, type PendingPress, type RendererProps, type ResolveOptions, type Resolved } from "./kind";
import { FLEX_ALIGN } from "./parts";

// The rocker switch: a glowing slot with a rocker in it, a pip
// that shows the state, and the label engraved under it. A cell holds one or two switches, since
// one is narrow; each is a control of its own (its own action, states and pending press), told
// apart by `data-part` on the switch.

export interface SwitchShown {
  state: WidgetState;
  label: string;
  /** The pip's color while active or processing. */
  color: string;
  armed: boolean;
}

interface RockerResolved extends Resolved {
  switches: SwitchShown[];
}

/** The order the whole widget reports its state in (the busiest switch wins). */
const RANK: Record<WidgetState, number> = { idle: 0, active: 1, processing: 2, pressed: 3 };

const conditionsOf = (s: RockerSwitch) => [s.processing?.when, s.active?.when];

/** One switch's state: held only if it's the part pressed; the pending press only if it's for this switch. */
export function switchShown(s: RockerSwitch, index: number, onColor: string, ctx: ValueContext, o: ResolveOptions): SwitchShown {
  const pending = o.pending && (o.pending.part ?? 0) === index ? o.pending : undefined;
  const state = controlState(s.processing?.when, s.active?.when, ctx, { ...o, pending, pressed: o.pressed && (o.part ?? 0) === index });
  const look = state === "active" ? s.active : state === "processing" ? s.processing : undefined;
  return {
    state,
    label: renderTemplate(look?.label ?? s.label, ctx, undefined, true),
    color: look?.color ?? (state === "processing" ? PROCESSING : onColor),
    armed: s.armed ?? false,
  };
}

const pipBlink = keyframes`
  50% {
    background: color-mix(in srgb, var(--pip) 25%, var(--theme-background));
    box-shadow: none;
  }
`;

/** The slot's width over its height: fixed, so the switch keeps its shape in any cell. */
const SLOT_ASPECT = 0.48;

/**
 * --room: the width each switch has; --k: a switch's height, the cell's height less the label, or
 * less when the room is too narrow for the slot. The slot keeps its shape (SLOT_ASPECT × --k wide)
 * and is as big as the cell allows.
 */
const Fit = styled.div`
  position: absolute;
  inset: 3px;
  display: flex;
  align-items: center;
  container-type: size;
`;

const Row2 = styled.div`
  --gap: 6cqw;
  --room: calc((100cqw - var(--gap) * (var(--count) - 1)) / var(--count));
  --k: min(calc(100cqh - 1.5em), calc(var(--room) / ${SLOT_ASPECT}));
  display: flex;
  gap: var(--gap);
  width: 100%;
  font-size: max(10px, calc(min(100cqh, var(--room) * 1.4) * 0.13 * var(--text-scale, 1)));
`;

const Switch = styled.div`
  display: grid;
  justify-items: center;
  gap: 0.35em;
`;

/** The slot: a glowing outline around the window. */
const Slot = styled.div`
  box-sizing: border-box;
  width: calc(var(--k) * ${SLOT_ASPECT});
  height: var(--k);
  padding: calc(var(--k) * 0.04);
  border-radius: calc(var(--k) * 0.07);
  background: #0a0b0d;
  box-shadow:
    0 0 0 max(2px, calc(var(--k) * 0.028)) color-mix(in srgb, var(--frame) 80%, white),
    0 0 calc(var(--k) * 0.1) color-mix(in srgb, var(--frame) 70%, transparent),
    inset 0 2px 6px rgb(0 0 0 / 0.9);

  [data-rejected="true"] & {
    box-shadow: 0 0 0 max(2px, calc(var(--k) * 0.028)) var(--press-rejected, var(--theme-rejected));
  }
`;

/** The rocker in the window: a crease across the middle, the raised half lighter (flips when active). */
const Window = styled.div`
  position: relative;
  height: 100%;
  border-radius: calc(var(--k) * 0.04);
  background: linear-gradient(180deg, #24272c 0%, #181a1e 48%, #0f1113 52%, #1a1c20 100%);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.05), inset 0 2px 4px rgb(0 0 0 / 0.6);
  transition: background 0.12s, filter 0.08s;

  [data-state="active"] > * > & {
    background: linear-gradient(180deg, #1a1c20 0%, #0f1113 48%, #181a1e 52%, #24272c 100%);
  }
  [data-state="pressed"] > * > & {
    filter: brightness(0.75);
  }
`;

const Pip = styled.span`
  position: absolute;
  left: 50%;
  bottom: 12%;
  width: min(40%, calc(var(--k) * 0.2));
  transform: translateX(-50%);
  height: max(3px, calc(var(--k) * 0.038));
  border-radius: 999px;
  background: color-mix(in srgb, var(--frame) 35%, var(--theme-background));
  transition: background 0.12s, box-shadow 0.12s;

  [data-armed="true"] > * > * > & {
    background: var(--frame);
    box-shadow: 0 0 calc(var(--k) * 0.06) var(--frame);
  }
  [data-state="active"] > * > * > &,
  [data-state="processing"] > * > * > & {
    background: color-mix(in srgb, var(--pip) 60%, #fff);
    box-shadow: 0 0 calc(var(--k) * 0.06) var(--pip);
  }
  [data-blink="true"] > * > * > & {
    animation: ${pipBlink} 0.5s steps(1) infinite;
  }
`;

const Engraved = styled.span`
  max-width: var(--room);
  overflow: hidden;
  color: #eef1f4;
  font-weight: 700;
  letter-spacing: 0.06em;
  line-height: 1;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-shadow: 0 1px 0 #000;
`;

function RockerView({ widget, resolved }: RendererProps<Rocker, RockerResolved>) {
  const count = Math.max(1, resolved.switches.length);
  const align = count === 1 ? FLEX_ALIGN[widget.align ?? "center"] : "space-evenly";
  const vars = { "--frame": widget.color ?? STANDBY, "--count": count, justifyContent: align } as CSSProperties;
  return (
    <Fit>
      <Row2 style={vars}>
        {resolved.switches.map((s, i) => (
          <Switch key={i} data-part={i} data-state={s.state} data-blink={s.state === "processing" && !widget.switches[i]?.steadyProcessing} data-armed={s.armed} style={{ "--pip": s.color } as CSSProperties}>
            <Slot>
              <Window>
                <Pip />
              </Window>
            </Slot>
            <Engraved>{s.label}</Engraved>
          </Switch>
        ))}
      </Row2>
    </Fit>
  );
}

/** One or two rocker switches in a glowing slot, each a control of its own. */
export const rockerKind = defineKind<Rocker, RockerResolved>({
  kind: "rocker",
  label: "Rocker switch",
  hint: "One or two cockpit switches",
  group: "controls",
  text: "sans",
  size: { w: 1, h: 1 },
  required: { switches: [{ label: "" }] },
  create: () => ({ switches: [{ label: "ENG" }] }),
  variants: rockerVariants(() => ({ switches: [{ label: "ENG" }] })),
  name: (w) => w.switches.map((s) => s.label).join(" / "),
  resolve: (w, ctx, o) => {
    const onColor = w.onColor ?? ACTIVE;
    const switches = w.switches.map((s, i) => switchShown(s, i, onColor, ctx, o));
    const state = switches.reduce<WidgetState>((best, s) => (RANK[s.state] > RANK[best] ? s.state : best), "idle");
    return { ...base(state, o), switches };
  },
  Renderer: RockerView,
  states: CONTROL_STATES,
  control: true,
  actionOf: (w, part) => w.switches[part]?.action,
  onState: (w, part) => w.switches[part]?.active?.when,
  actions: (w) => w.switches.flatMap((s) => (s.action ? [s.action] : [])),
  pending: {
    start: (w, ctx, part = 0) => {
      const s = w.switches[part];
      const ms = s?.pendingTimeoutMs;
      return s && ms && ms > 0 ? { at: ctx.now, until: ctx.now + ms, signature: signatureOf(conditionsOf(s), ctx), part } : undefined;
    },
    isOver: (p: PendingPress, w, ctx) => {
      const s = w.switches[p.part ?? 0];
      return !s || isPendingOver(p, signatureOf(conditionsOf(s), ctx), ctx.now);
    },
  },
  upgrade,
});

/** The rocker-wide steady flag from before each switch had its own: onto every switch. */
function upgrade(raw: Record<string, unknown>): Record<string, unknown> {
  if (!("steadyProcessing" in raw)) return raw;
  const { steadyProcessing, ...rest } = raw;
  if (!steadyProcessing || !Array.isArray(rest.switches)) return rest;
  return { ...rest, switches: (rest.switches as RockerSwitch[]).map((s) => ({ ...s, steadyProcessing: true })) };
}
