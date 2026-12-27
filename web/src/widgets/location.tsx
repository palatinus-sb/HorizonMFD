import styled from "@emotion/styled";
import { locationOf, shownPlaces, type LocationReading } from "../layout/location";
import { themeRef } from "../layout/theme";
import { NO_VALUE } from "../layout/format";
import type { Location, TextAlign, ValueRef, WidgetState } from "../layout/types";
import { readValue } from "../layout/values";
import { base, defineKind, type RendererProps, type Resolved } from "./kind";
import { fitPx, fitText, FLEX_ALIGN, Panel, PanelLine, PanelTitle } from "./parts";
import { useLineRoom } from "./useLineRoom";

// Where the player is: the place itself and the ones around it (out to the star system), whose law
// applies there, and whether it's an armistice zone.

const SOURCE: ValueRef = { section: "actor", path: "state.location" };

export const DEFAULT_ARMISTICE = themeRef("info");

/** What the editor's preview shows for each state. */
const PREVIEW: Partial<Record<WidgetState, LocationReading>> = {
  idle: { places: ["Stanton", "Crusader", "Yela"], jurisdiction: "Crusader", armistice: false },
  active: { places: ["Stanton", "Crusader", "Orison"], jurisdiction: "Crusader", armistice: true },
};

interface LocationResolved extends Resolved {
  /** Those it's told to show. */
  places: string[];
  /** The game sends no place, though the widget is to show one. */
  unknown: boolean;
  jurisdiction?: string;
  armistice: boolean;
  armisticeColor: string;
}

/** Its lines close together, so that all of them fit a cell one row high. */
const Lines = styled(Panel)`
  gap: ${fitPx(2)};
`;

/** The places around it on one line. Cut at the start when too long: the nearest ones say the most. */
const Trail = styled(PanelTitle)`
  flex: none;
  direction: rtl;
  font-size: ${fitText(15)};
  letter-spacing: 0.04em;
`;

/** Room below the line for a "g" or "p", which the hidden overflow would cut; takes up no height. */
const DESCENDERS = "margin-bottom: -0.15em; padding-bottom: 0.15em;";

const Place = styled.span`
  flex: none;
  ${DESCENDERS}
  overflow: hidden;
  color: var(--widget-color);
  font-size: ${fitText(20)};
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

const Tree = styled.div`
  flex: 1;
  min-height: 0;
  overflow: hidden;
  font-size: ${fitText(16)};
  line-height: 1.22;
`;

const Level = styled.div`
  ${DESCENDERS}
  overflow: hidden;
  color: var(--theme-muted);
  white-space: nowrap;
  text-overflow: ellipsis;

  &:last-of-type {
    color: var(--widget-color);
    font-weight: 600;
  }
`;

/** Gives way before the name beside it. */
const Caption = styled(PanelTitle)`
  flex: 0 1000 auto;
  font-size: ${fitText(13)};
`;

const Law = styled.span`
  && {
    flex: 0 1 auto;
  }
  min-width: 0;
  overflow: hidden;
  font-size: ${fitText(16)};
  white-space: nowrap;
  text-overflow: ellipsis;
`;

/** The jurisdiction with the armistice badge beside it, or below it when they don't both fit. */
const Zone = styled.div`
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  gap: ${fitPx(2)} ${fitPx(10)};
`;

/** Only cut short when it's too long for a line of its own. */
const Jurisdiction = styled(PanelLine)`
  max-width: 100%;
`;

const Badge = styled.span`
  flex: none;
  max-width: 100%;
  box-sizing: border-box;
  overflow: hidden;
  padding: 0 ${fitPx(6)};
  border: 1px solid currentColor;
  border-radius: 2px;
  font-size: ${fitText(12)};
  font-weight: 600;
  letter-spacing: 0.08em;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

function PlaceTree({ places, align, measureKey }: { places: string[]; align: TextAlign; measureKey: string }) {
  const { boxRef, room } = useLineRoom<HTMLDivElement>(measureKey);
  // The outer places give way first.
  const shown = places.slice(-Math.max(1, Math.min(room, places.length)));
  return (
    // Moved as a whole: its lines keep their indents.
    <Tree ref={boxRef} style={{ alignSelf: FLEX_ALIGN[align], maxWidth: "100%" }}>
      {shown.map((place, i) => (
        <Level key={i} style={{ paddingLeft: `${i}em` }}>
          {i > 0 && "└ "}
          {place}
        </Level>
      ))}
    </Tree>
  );
}

function LocationView({ widget, resolved }: RendererProps<Location, LocationResolved>) {
  const { places, unknown, jurisdiction, armistice } = resolved;
  const around = places.slice(0, -1);
  const align = widget.align ?? "left";
  const law = widget.showJurisdiction !== false && jurisdiction;
  const badge = widget.showArmistice !== false && armistice;
  return (
    <Lines>
      {widget.look === "tree" && places.length > 0 ? (
        <PlaceTree places={places} align={align} measureKey={`${widget.font?.size ?? ""}`} />
      ) : (
        <>
          {/* LTR marks keep the separators in place inside the right-to-left box. */}
          {around.length > 0 && <Trail style={{ textAlign: align }}>{`\u200e${around.join(" › ")}\u200e`}</Trail>}
          {(places.length > 0 || unknown) && <Place style={{ textAlign: align }}>{places.at(-1) ?? NO_VALUE}</Place>}
        </>
      )}
      {(law || badge) && (
        <Zone style={{ justifyContent: FLEX_ALIGN[align] }}>
          {law && (
            <Jurisdiction>
              <Caption>JURISDICTION</Caption>
              <Law>{law}</Law>
            </Jurisdiction>
          )}
          {badge && <Badge style={{ color: resolved.armisticeColor }}>ARMISTICE ZONE</Badge>}
        </Zone>
      )}
    </Lines>
  );
}

/** Where the player is, with the jurisdiction. */
export const locationKind = defineKind<Location, LocationResolved>({
  kind: "location",
  label: "Location",
  hint: "Place, jurisdiction and armistice zone",
  group: "status",
  text: "sans",
  square: false,
  size: { w: 3, h: 2 },
  create: () => ({}),
  name: () => "Location",
  resolve: (w, ctx, o) => {
    const reading = (o.forced && PREVIEW[o.forced]) ?? locationOf(readValue(ctx, SOURCE).value) ?? { places: [], armistice: false };
    const lines = { system: w.showSystem !== false, between: w.showBetween !== false, place: w.showPlace !== false };
    return {
      ...base(reading.armistice ? "active" : "idle", o, { color: w.color ?? themeRef("text") }),
      ...reading,
      places: shownPlaces(reading.places, lines),
      unknown: reading.places.length === 0 && (lines.system || lines.between || lines.place),
      armisticeColor: w.armisticeColor ?? DEFAULT_ARMISTICE,
    };
  },
  states: ["idle", "active"],
  stateLabels: { idle: "Outside", active: "Armistice" },
  Renderer: LocationView,
});
