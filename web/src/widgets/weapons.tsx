import styled from "@emotion/styled";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { ValueRef, Weapons, WidgetState } from "../layout/types";
import { readValue } from "../layout/values";
import { groupWeapons, weaponName, weaponsOf, type Weapon, type WeaponReadiness } from "../layout/weapons";
import { base, defineKind, type RendererProps, type Resolved } from "./kind";
import { fitPx, fitText, Panel, PanelEmpty, PanelTitle } from "./parts";
import { useLineRoom } from "./useLineRoom";

// The ship's weapons: a line per type with a light for each gun, or a line per gun. A light is on
// when its gun is ready to fire, an outline when it isn't, and dark without power.

const SOURCE: ValueRef = { section: "weapons", path: "weapons" };

export const DEFAULT_EMPTY = "NO WEAPONS";
export const DEFAULT_READY = themeRef("success");

/** More guns of a type than this show only their count. */
const MAX_LIGHTS = 8;

const READINESS_TEXT: Record<WeaponReadiness, string> = { ready: "READY", waiting: "—", off: "OFF" };

const guns = (id: string, ...readiness: WeaponReadiness[]): Weapon[] => readiness.map((r) => ({ ...weaponName(id), readiness: r }));

/** What the editor's preview shows for each state. */
const PREVIEW: Partial<Record<WidgetState, Weapon[]>> = {
  idle: [...guns("KLWE_LaserRepeater_S5", "waiting", "waiting", "waiting", "waiting"), ...guns("BEHR_BallisticGatling_S3", "waiting", "off")],
  active: [...guns("KLWE_LaserRepeater_S5", "ready", "ready", "ready", "waiting"), ...guns("BEHR_BallisticGatling_S3", "ready", "off")],
};

interface WeaponLine {
  name: string;
  guns: WeaponReadiness[];
  /** At the end of the line: how many are ready, or whether the one is. */
  text: string;
}

interface WeaponsResolved extends Resolved {
  label?: string;
  lines: WeaponLine[];
  emptyText: string;
}

const List = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: ${fitPx(3)};
  min-height: 0;
  overflow: hidden;
  font-size: ${fitText(14)};
  line-height: 1.3;
`;

const Line = styled.div`
  display: flex;
  flex: none;
  align-items: center;
  gap: ${fitPx(8)};
  min-width: 0;
`;

const Name = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

const Lights = styled.span`
  display: flex;
  flex: none;
  gap: ${fitPx(3)};
`;

const Light = styled.span`
  box-sizing: border-box;
  width: ${fitPx(9)};
  height: ${fitPx(9)};
  border: 1px solid var(--widget-color);

  &[data-readiness="ready"] {
    background: var(--widget-color);
    box-shadow: 0 0 4px color-mix(in srgb, var(--widget-color) 60%, transparent);
  }
  &[data-readiness="off"] {
    border-color: var(--theme-muted);
    opacity: 0.4;
  }
`;

const State = styled.span`
  flex: none;
  min-width: 3ch;
  color: var(--theme-muted);
  font-variant-numeric: tabular-nums;
  text-align: right;

  &[data-ready="true"] {
    color: var(--widget-color);
  }
`;

const More = styled.div`
  flex: none;
  color: var(--theme-muted);
`;

function WeaponList({ lines, separate, measureKey }: { lines: WeaponLine[]; separate: boolean; measureKey: string }) {
  const { boxRef, room } = useLineRoom<HTMLDivElement>(measureKey);
  // The last line that fits says how many don't.
  const shown = room >= lines.length ? lines : lines.slice(0, Math.max(1, room - 1));
  const more = lines.length - shown.length;
  return (
    <List ref={boxRef}>
      {shown.map((line, i) => {
        const lights = line.guns.length <= MAX_LIGHTS && (
          <Lights aria-hidden>
            {line.guns.map((readiness, g) => (
              <Light key={g} data-readiness={readiness} />
            ))}
          </Lights>
        );
        return (
          <Line key={i}>
            {separate && lights}
            <Name>{line.name}</Name>
            {!separate && lights}
            <State data-ready={line.guns.every((r) => r === "ready") || undefined}>{line.text}</State>
          </Line>
        );
      })}
      {more > 0 && room > 1 && <More>+{more} more</More>}
    </List>
  );
}

function WeaponsView({ widget, resolved }: RendererProps<Weapons, WeaponsResolved>) {
  const { label, lines, emptyText } = resolved;
  return (
    <Panel>
      {label && <PanelTitle style={{ flex: "none" }}>{label}</PanelTitle>}
      {lines.length > 0 ? <WeaponList lines={lines} separate={widget.separate ?? false} measureKey={`${widget.font?.size ?? ""}`} /> : <PanelEmpty>{emptyText}</PanelEmpty>}
    </Panel>
  );
}

function linesOf(w: Weapons, weapons: Weapon[]): WeaponLine[] {
  const named = ({ maker, name }: { maker?: string; name: string }) => (w.showMaker && maker ? `${maker} ${name}` : name);
  if (w.separate) return weapons.map((weapon) => ({ name: named(weapon), guns: [weapon.readiness], text: READINESS_TEXT[weapon.readiness] }));
  return groupWeapons(weapons).map((group) => ({ name: named(group), guns: group.guns, text: `${group.ready}/${group.guns.length}` }));
}

/** The ship's weapons and which are ready to fire. */
export const weaponsKind = defineKind<Weapons, WeaponsResolved>({
  kind: "weapons",
  label: "Weapons",
  hint: "The ship's guns and which are ready to fire",
  group: "status",
  text: "sans",
  square: false,
  size: { w: 3, h: 2 },
  create: () => ({
    label: "WEAPONS",
    // Guns can count as ready in NAV mode too, where they don't fire.
    dimmedWhen: { ref: { section: "vehicle", path: "state.master_mode.mode" }, op: "==", value: "VEHICLE_MASTER_MODE_NAVIGATION" },
  }),
  name: (w) => w.label ?? "Weapons",
  resolve: (w, ctx, o) => {
    const weapons = (o.forced && PREVIEW[o.forced]) ?? weaponsOf(readValue(ctx, SOURCE).value);
    return {
      ...base(weapons.some((weapon) => weapon.readiness === "ready") ? "active" : "idle", o, { color: w.readyColor ?? DEFAULT_READY }),
      label: w.label === undefined ? undefined : renderTemplate(w.label, ctx, undefined, true),
      lines: linesOf(w, weapons),
      emptyText: renderTemplate(w.emptyText ?? DEFAULT_EMPTY, ctx, undefined, true),
    };
  },
  states: ["idle", "active"],
  stateLabels: { idle: "Not ready", active: "Ready" },
  Renderer: WeaponsView,
});
