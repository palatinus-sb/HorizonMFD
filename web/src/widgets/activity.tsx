import styled from "@emotion/styled";
import { DEFAULT_EVENT_TYPES, EVENT_TYPES, eventsOf, eventTime, type ActivityEvent, type EventType } from "../layout/activity";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { Activity, ValueRef } from "../layout/types";
import { readValue } from "../layout/values";
import { ACTIVE, base, defineKind, INFO, PROCESSING, STANDBY, type KindVariant, type RendererProps, type Resolved } from "./kind";
import { fitPx, fitText, LineList, Panel, PanelEmpty, PanelTitle } from "./parts";

// What happened to the player, the newest first: contracts, injuries, ships destroyed…

const SOURCE: ValueRef = { section: "log_activity", path: "" };

export const DEFAULT_EMPTY = "NO ACTIVITY";

const MUTED = themeRef("muted");
const TYPE_COLORS: Record<EventType, string> = {
  contract: ACTIVE,
  objective: ACTIVE,
  injury: themeRef("text"),
  vehicle: STANDBY,
  blueprint: INFO,
  quantum: INFO,
  hangar: MUTED,
  zone: MUTED,
  jurisdiction: MUTED,
};
const TONE_COLORS = { caution: PROCESSING, bad: themeRef("rejected") };

const minutes = (n: number) => n * 60_000;

/** What the editor's preview shows, for the types picked. */
const PREVIEW: (Omit<ActivityEvent, "at"> & { ago: number })[] = [
  { ago: minutes(1), type: "contract", text: "Contract complete: Clear the board" },
  { ago: minutes(2), type: "objective", text: "Objective complete: Defeat the leader" },
  { ago: minutes(4), type: "vehicle", text: "Destroyed: Aegis Vanguard" },
  { ago: minutes(5), type: "injury", text: "Severe injury: torso, tier 1", tone: "bad" },
  { ago: minutes(9), type: "blueprint", text: "Blueprint received: P4-AR Rifle" },
  { ago: minutes(11), type: "quantum", text: "Quantum travel complete: Aegis Vanguard" },
  { ago: minutes(12), type: "zone", text: "Entered armistice zone" },
  { ago: minutes(20), type: "jurisdiction", text: "Entered Crusader Industries jurisdiction" },
  { ago: minutes(31), type: "hangar", text: "Hangar request completed" },
];

interface ActivityResolved extends Resolved {
  label?: string;
  events: ActivityEvent[];
  emptyText: string;
}

const ROW = 1.5;

const Line = styled.div`
  display: flex;
  flex: none;
  align-items: center;
  gap: ${fitPx(9)};
  min-width: 0;
`;

const Time = styled.span`
  flex: none;
  color: var(--theme-muted);
  font-size: ${fitText(12)};
  font-variant-numeric: tabular-nums;
`;

const Dot = styled.span`
  flex: none;
  width: ${fitPx(6)};
  height: ${fitPx(6)};
`;

const Text = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

function ActivityView({ widget, resolved }: RendererProps<Activity, ActivityResolved>) {
  const { label, events, emptyText } = resolved;
  return (
    <Panel>
      {label && <PanelTitle style={{ flex: "none" }}>{label}</PanelTitle>}
      {events.length > 0 ? (
        <LineList lines={events} measureKey={`${widget.font?.size ?? ""}`} style={{ lineHeight: ROW }} more={false}>
          {(event, i) => (
            <Line key={`${event.at} ${i}`}>
              <Time>{eventTime(event.at)}</Time>
              <Dot style={{ background: event.tone ? TONE_COLORS[event.tone] : TYPE_COLORS[event.type] }} />
              <Text>{event.text}</Text>
            </Line>
          )}
        </LineList>
      ) : (
        <PanelEmpty>{emptyText}</PanelEmpty>
      )}
    </Panel>
  );
}

/** The types a widget shows; a hand-written value that isn't a list is the default. */
export const shownTypes = (w: Pick<Activity, "types">): readonly EventType[] => (Array.isArray(w.types) ? w.types : DEFAULT_EVENT_TYPES);

const variant = (id: string, label: string, hint: string, title: string, types?: readonly EventType[]): KindVariant<Activity> => ({
  id,
  label,
  hint,
  create: () => ({ label: title, ...(types && { types: [...types] }) }),
});

/** Ready-made picks of event types. */
const VARIANTS: readonly KindVariant<Activity>[] = [
  variant("highlights", "Highlights", "All but the most frequent events", "ACTIVITY"),
  variant("all", "Everything", "Every kind of event", "ACTIVITY", EVENT_TYPES),
  variant("combat", "Combat", "Injuries, ships destroyed", "COMBAT", ["injury", "vehicle"]),
  variant("contracts", "Contracts and blueprints", "Contracts, blueprints received", "CONTRACTS", ["contract", "blueprint"]),
  variant("travel", "Ship movement", "Quantum travel, hangars, zones", "SHIP MOVEMENT", ["quantum", "hangar", "zone", "jurisdiction"]),
];

/** The latest events from the game's log. */
export const activityKind = defineKind<Activity, ActivityResolved>({
  kind: "activity",
  label: "Activity",
  hint: "What happened: contracts, injuries, ships destroyed",
  group: "status",
  text: "sans",
  square: false,
  size: { w: 3, h: 2 },
  create: VARIANTS[0].create,
  variants: VARIANTS,
  variantState: "active",
  name: (w) => w.label ?? "Activity",
  resolve: (w, ctx, o) => {
    const types = shownTypes(w);
    const preview = () => PREVIEW.filter((e) => types.includes(e.type)).map(({ ago, ...event }) => ({ ...event, at: ctx.now - ago }));
    const events = o.forced === undefined ? eventsOf(readValue(ctx, SOURCE).value, types) : o.forced === "active" ? preview() : [];
    return {
      ...base(events.length > 0 ? "active" : "idle", o),
      label: w.label === undefined ? undefined : renderTemplate(w.label, ctx, undefined, true),
      events,
      emptyText: renderTemplate(w.emptyText ?? DEFAULT_EMPTY, ctx, undefined, true),
    };
  },
  states: ["idle", "active"],
  stateLabels: { idle: "None", active: "Events" },
  Renderer: ActivityView,
});
