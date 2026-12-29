import styled from "@emotion/styled";
import type { CSSProperties } from "react";
import { BODY_PART_LABELS, describeInjuries, injuriesOf, type Injury } from "../layout/injuries";
import { renderTemplate } from "../layout/template";
import type { Injuries, ValueRef } from "../layout/types";
import { readValue } from "../layout/values";
import { BodyFigure, FIGURE_LINE, SEVERITY_COLORS, type FigurePart, type PartLook } from "./bodyFigure";
import { base, defineKind, STANDBY, type RendererProps, type Resolved } from "./kind";
import { fitPx, fitText, LineList, Panel, PanelEmpty, PanelTitle } from "./parts";

// The player's injuries: the injured parts of a figure in the colors of the game's HUD, with the tier
// of treatment each takes, and by name.

export const INJURIES_SOURCE: ValueRef = { section: "log_injuries", path: "" };

export const DEFAULT_EMPTY = "NO INJURIES";
export const DEFAULT_FIGURE = STANDBY;

/** What the editor's previews show. */
export const PREVIEW_INJURIES: Injury[] = [
  { part: "torso", severity: "severe", tier: 1 },
  { part: "leftArm", severity: "moderate", tier: 2 },
  { part: "head", severity: "minor", tier: 3 },
];

interface InjuriesResolved extends Resolved {
  label?: string;
  injuries: Injury[];
  emptyText: string;
}

const Body = styled.div`
  --figure-line: ${FIGURE_LINE};
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: ${fitPx(16)};
  min-height: 0;

  & > svg {
    flex: none;
    max-width: 50%;
    height: 100%;
  }
  & > svg:only-child {
    max-width: 100%;
  }
`;

const Names = styled.div`
  display: flex;
  flex: 1;
  align-self: stretch;
  min-width: 0;
`;

/** Row height of the names, em. */
const ROW = 2.5;

const Line = styled.div`
  display: flex;
  flex: none;
  gap: ${fitPx(9)};
  height: ${ROW}em;
  min-width: 0;
  line-height: 1.25;
`;

const Swatch = styled.span`
  flex: none;
  width: 0.65em;
  height: 0.65em;
  margin-top: 0.3em;
`;

const Text = styled.div`
  min-width: 0;

  & > div {
    overflow: hidden;
    font-weight: 600;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  & > div + div {
    color: var(--theme-muted);
    font-size: ${fitText(12.5)};
    font-weight: 400;
  }
`;

function injuryLooks(injuries: Injury[]): Partial<Record<FigurePart, PartLook>> {
  return Object.fromEntries(
    injuries.map(({ part, severity, tier }) => {
      const color = SEVERITY_COLORS[severity];
      return [part, { fill: color, line: color, crossed: severity === "severe", label: tier === undefined ? undefined : String(tier) }];
    }),
  );
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

function InjuriesView({ widget, resolved }: RendererProps<Injuries, InjuriesResolved>) {
  const { label, injuries, emptyText } = resolved;
  const show = widget.show ?? "both";
  const empty = <PanelEmpty style={{ alignSelf: "center" }}>{emptyText}</PanelEmpty>;
  return (
    <Panel style={{ "--figure": widget.figureColor ?? DEFAULT_FIGURE } as CSSProperties}>
      {label && <PanelTitle style={{ flex: "none" }}>{label}</PanelTitle>}
      <Body>
        {show !== "names" && <BodyFigure parts={injuryLooks(injuries)} description={describeInjuries(injuries)} labels sides />}
        {show !== "figure" &&
          (injuries.length > 0 ? (
            <Names>
              <LineList lines={injuries} measureKey={`${widget.font?.size ?? ""}`} style={{ lineHeight: ROW, justifyContent: show === "both" ? "center" : undefined }}>
                {({ part, severity, tier }) => (
                  <Line key={part}>
                    <Swatch style={{ background: SEVERITY_COLORS[severity] }} />
                    <Text>
                      <div>{BODY_PART_LABELS[part]}</div>
                      <div>
                        {capital(severity)}
                        {tier !== undefined && `, tier ${tier}`}
                      </div>
                    </Text>
                  </Line>
                )}
              </LineList>
            </Names>
          ) : (
            empty
          ))}
      </Body>
    </Panel>
  );
}

/** The player's injuries on a figure and by name. */
export const injuriesKind = defineKind<Injuries, InjuriesResolved>({
  kind: "injuries",
  label: "Injuries",
  hint: "Where you are injured and the treatment it takes",
  group: "status",
  text: "sans",
  square: false,
  size: { w: 3, h: 2 },
  create: () => ({ label: "INJURIES" }),
  name: (w) => w.label ?? "Injuries",
  resolve: (w, ctx, o) => {
    const injuries = o.forced === undefined ? injuriesOf(readValue(ctx, INJURIES_SOURCE).value) : o.forced === "active" ? PREVIEW_INJURIES : [];
    return {
      ...base(injuries.length > 0 ? "active" : "idle", o),
      label: w.label === undefined ? undefined : renderTemplate(w.label, ctx, undefined, true),
      injuries,
      emptyText: renderTemplate(w.emptyText ?? DEFAULT_EMPTY, ctx, undefined, true),
    };
  },
  states: ["idle", "active"],
  stateLabels: { idle: "None", active: "Injured" },
  Renderer: InjuriesView,
});
