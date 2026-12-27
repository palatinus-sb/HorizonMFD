import styled from "@emotion/styled";
import { contractOf, timeLeft, type ContractReading } from "../layout/contract";
import { formatDuration } from "../layout/format";
import { renderTemplate } from "../layout/template";
import { themeRef } from "../layout/theme";
import type { Contract, ValueRef } from "../layout/types";
import { readValue, toNumber } from "../layout/values";
import { base, defineKind, type RendererProps, type Resolved } from "./kind";
import { fitPx, fitText, Panel, PanelEmpty, PanelLine, PanelTitle } from "./parts";
import { useLineRoom } from "./useLineRoom";

// The contract the player tracks: what it is, what to do now, how far it is and the time left. A
// card, or two lines for a flat cell.

const SOURCE: ValueRef = { section: "actor", path: "state.tracked_contract.details" };
const GAME_TIME: ValueRef = { section: "header", path: "game_time_unix_ms" };

export const DEFAULT_EMPTY = "NO CONTRACT TRACKED";

/** More objectives than this are one bar instead of a segment each. */
const MAX_SEGMENTS = 12;

/** What the editor's preview shows for a tracked one. */
const PREVIEW: ContractReading = { title: "Deliver medical supplies", giver: "Covalex Shipping", objective: "Collect the package from Everus Harbor", done: 2, total: 4 };
const PREVIEW_LEFT = 24 * 60 + 10;

interface ContractResolved extends Resolved {
  contract?: ContractReading;
  label?: string;
  /** "24:10", when it runs out and the time is shown. */
  time?: string;
  emptyText: string;
}

const Title = styled.span`
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--theme-text);
  font-size: ${fitText(17)};
  font-weight: 600;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

const Giver = styled.span`
  flex: none;
  overflow: hidden;
  color: var(--theme-muted);
  font-size: ${fitText(13)};
  white-space: nowrap;
  text-overflow: ellipsis;
`;

const Figure = styled.span`
  color: var(--theme-text);
  font-size: ${fitText(14)};
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
`;

/** The card's objective: as many whole lines as are left between the title and the progress. */
const ObjectiveBox = styled.div`
  flex: 1;
  min-height: 0;
  overflow: hidden;
  font-size: ${fitText(15)};
  line-height: 1.3;
`;

const Objective = styled.div`
  display: -webkit-box;
  overflow: hidden;
  padding-left: 1.1em;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;

  &::before {
    content: "▸";
    float: left;
    width: 1.1em;
    margin-left: -1.1em;
    color: var(--widget-color);
  }
`;

const ObjectiveLine = styled.span`
  min-width: 0;
  overflow: hidden;
  font-size: ${fitText(15)};
  white-space: nowrap;
  text-overflow: ellipsis;

  &::before {
    content: "▸ ";
    color: var(--widget-color);
  }
`;

const Progress = styled.div`
  display: flex;
  flex: none;
  align-items: center;
  gap: ${fitPx(8)};
`;

const Bar = styled.div`
  display: flex;
  flex: 1;
  gap: ${fitPx(3)};
  height: ${fitPx(6)};
`;

const Segment = styled.div`
  flex: 1;
  background: color-mix(in srgb, var(--widget-color) 25%, transparent);

  &[data-done="true"] {
    background: var(--widget-color);
  }
`;

function ProgressBar({ done, total }: { done: number; total: number }) {
  return (
    <Progress>
      <Bar role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        {total <= MAX_SEGMENTS ? (
          Array.from({ length: total }, (_, i) => <Segment key={i} data-done={i < done || undefined} />)
        ) : (
          <Segment style={{ background: `linear-gradient(90deg, var(--widget-color) ${(done / total) * 100}%, color-mix(in srgb, var(--widget-color) 25%, transparent) 0)` }} />
        )}
      </Bar>
      <Figure>
        {done}/{total}
      </Figure>
    </Progress>
  );
}

function ObjectiveText({ text, measureKey }: { text: string; measureKey: string }) {
  const { boxRef, room } = useLineRoom<HTMLDivElement>(measureKey);
  return (
    <ObjectiveBox ref={boxRef}>
      {room > 0 && <Objective style={{ WebkitLineClamp: Number.isFinite(room) ? room : undefined }}>{text}</Objective>}
    </ObjectiveBox>
  );
}

function ContractView({ widget, resolved }: RendererProps<Contract, ContractResolved>) {
  const { contract, label, time, emptyText } = resolved;
  if (!contract) {
    return (
      <Panel>
        <PanelEmpty>{emptyText}</PanelEmpty>
      </Panel>
    );
  }
  const progress = widget.showProgress !== false && contract.total > 0;
  if (widget.look === "compact") {
    return (
      <Panel>
        <PanelLine>
          <Title>{contract.title}</Title>
          {progress && (
            <Figure>
              {contract.done}/{contract.total}
            </Figure>
          )}
        </PanelLine>
        {(contract.objective || time) && (
          <PanelLine>
            {contract.objective ? <ObjectiveLine>{contract.objective}</ObjectiveLine> : <span />}
            {time && <Figure>{time}</Figure>}
          </PanelLine>
        )}
      </Panel>
    );
  }
  return (
    <Panel>
      {(label || time) && (
        <PanelLine>
          <PanelTitle>{label}</PanelTitle>
          {time && <Figure>{time}</Figure>}
        </PanelLine>
      )}
      <Title style={{ flex: "none" }}>{contract.title}</Title>
      {widget.showGiver !== false && contract.giver && <Giver>{contract.giver}</Giver>}
      {contract.objective && <ObjectiveText text={contract.objective} measureKey={`${widget.font?.size ?? ""}`} />}
      {progress && <ProgressBar done={contract.done} total={contract.total} />}
    </Panel>
  );
}

/** The tracked contract, its current objective and its progress. */
export const contractKind = defineKind<Contract, ContractResolved>({
  kind: "contract",
  label: "Contract",
  hint: "The tracked contract and its objective",
  group: "status",
  text: "sans",
  square: false,
  size: { w: 3, h: 2 },
  create: () => ({ label: "CONTRACT" }),
  name: (w) => w.label ?? "Contract",
  resolve: (w, ctx, o) => {
    const live = o.forced === undefined ? contractOf(readValue(ctx, SOURCE).value) : undefined;
    const contract = o.forced === "active" ? PREVIEW : live;
    const left = o.forced === "active" ? PREVIEW_LEFT : timeLeft(live?.endsAt, ctx.now, toNumber(readValue(ctx, GAME_TIME).value));
    return {
      ...base(contract ? "active" : "idle", o, { color: w.color ?? themeRef("standby") }),
      contract,
      label: w.label === undefined ? undefined : renderTemplate(w.label, ctx, undefined, true),
      time: left === undefined || w.showTime === false ? undefined : formatDuration(left),
      emptyText: renderTemplate(w.emptyText ?? DEFAULT_EMPTY, ctx, undefined, true),
    };
  },
  states: ["idle", "active"],
  stateLabels: { idle: "None", active: "Tracked" },
  Renderer: ContractView,
});
