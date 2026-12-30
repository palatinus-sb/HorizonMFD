import styled from "@emotion/styled";
import { useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { contractOf, heldContracts, timeLeft, type ContractReading, type HeldContract } from "../layout/contract";
import { formatDuration } from "../layout/format";
import { renderTemplate } from "../layout/template";
import type { Contract, ValueRef } from "../layout/types";
import { readValue, toNumber } from "../layout/values";
import { ACTIVE, base, defineKind, type RendererProps, type Resolved } from "./kind";
import { fitPx, fitText, LineList, Panel, PanelEmpty, PanelLine, PanelTitle } from "./parts";
import { useLineRoom } from "./useLineRoom";

// The contract the player tracks: what it is, what to do now, how far it is and the time left. A
// card, or two lines for a flat cell. It can also list all contracts held (the game only tells the
// app which ones in its log), alone or a tap away. A tap only changes what this device shows: the
// game has no way to track another contract from outside.

const SOURCE: ValueRef = { section: "actor", path: "state.tracked_contract.details" };
const HELD: ValueRef = { section: "log_contracts", path: "" };
const GAME_TIME: ValueRef = { section: "header", path: "game_time_unix_ms" };

/** What it says without a contract, unless it has its own text. */
export const defaultEmpty = (w: Pick<Contract, "show">) => ((w.show ?? "tracked") === "tracked" ? "NO CONTRACT TRACKED" : "NO CONTRACTS");

/** More objectives than this are one bar instead of a segment each. */
const MAX_SEGMENTS = 12;

/** What the editor's preview shows for a tracked one. */
const PREVIEW: ContractReading = { title: "Deliver medical supplies", giver: "Covalex Shipping", objective: "Collect the package from Everus Harbor", done: 2, total: 4 };
const PREVIEW_LEFT = 24 * 60 + 10;
const PREVIEW_HELD = {
  contracts: [
    { id: "2", title: "Bulk haul: potassium", objectives: [{ text: "Deliver the cargo", state: "OBJECTIVE_STATE_OPEN" }, {}], objectives_completed: 1 },
    { id: "3", title: "Return stolen parts", objectives: [{ text: "Search the wreck", state: "OBJECTIVE_STATE_OPEN" }], objectives_completed: 0 },
  ],
};

interface ContractResolved extends Resolved {
  /** The tracked one. */
  contract?: ContractReading;
  /** All of them; empty when only the tracked one is asked for. */
  held: HeldContract[];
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

const measureKeyOf = (widget: Contract) => `${widget.font?.size ?? ""}`;

// ---------- The list ----------

const Mark = styled.span`
  box-sizing: border-box;
  flex: none;
  width: 0.5em;
  height: 0.5em;
  margin: 0 0.1em;
  border: 1px solid var(--theme-muted);
  transform: rotate(45deg);

  &[data-tracked="true"] {
    border-color: var(--widget-color);
    background: var(--widget-color);
  }
`;

const Row = styled.div`
  display: flex;
  flex: none;
  align-items: center;
  gap: ${fitPx(9)};
  width: 100%;
  min-width: 0;
`;

const RowTitle = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--theme-text);
  font-weight: 600;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

/** What can be tapped looks like a button: a frame and a tint in the widget's color. */
const tappable = `
  border: 1px solid color-mix(in srgb, var(--widget-color) 65%, transparent);
  background: color-mix(in srgb, var(--widget-color) 14%, transparent);
`;

/** A list to scroll and pick from, its rows tall enough to hit. */
const Picker = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${fitPx(5)};
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  font-size: ${fitText(15)};
  scrollbar-width: thin;
  scrollbar-color: var(--theme-frame) transparent;
`;

const PickRow = styled.button`
  display: flex;
  flex: none;
  align-items: center;
  gap: ${fitPx(9)};
  box-sizing: border-box;
  width: 100%;
  min-height: max(${fitPx(40)}, 2em);
  padding: 0 ${fitPx(10)};
  ${tappable}
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;

  /* The row leaves room for the arrow after it. */
  & > :first-child {
    flex: 1;
  }
  &[data-shown="true"] {
    border-color: var(--widget-color);
    background: color-mix(in srgb, var(--widget-color) 30%, transparent);
  }
  &:active {
    background: color-mix(in srgb, var(--widget-color) 45%, transparent);
  }
`;

const Chevron = styled.span`
  flex: none;
  color: var(--widget-color);
  font-size: 1.3em;
  font-weight: 600;
  line-height: 1;
`;

function ContractRow({ contract, progress }: { contract: HeldContract; progress: boolean }) {
  return (
    <Row>
      <Mark data-tracked={contract.tracked || undefined} {...(contract.tracked ? { role: "img", "aria-label": "Tracked" } : {})} />
      <RowTitle>{contract.title}</RowTitle>
      {progress && contract.total > 0 && (
        <Figure>
          {contract.done}/{contract.total}
        </Figure>
      )}
    </Row>
  );
}

function ListHead({ label, count }: { label?: string; count: number }) {
  if (!label) return null;
  return (
    <PanelLine>
      <PanelTitle>{label}</PanelTitle>
      <Figure>{count}</Figure>
    </PanelLine>
  );
}

/** Every contract on a line of its own, as many as fit. */
function HeldList({ widget, resolved }: RendererProps<Contract, ContractResolved>) {
  const { held, label } = resolved;
  const compact = widget.look === "compact";
  return (
    <Panel>
      {!compact && <ListHead label={label} count={held.length} />}
      <LineList lines={held} measureKey={`${measureKeyOf(widget)} ${compact}`} style={compact ? undefined : { fontSize: fitText(15), lineHeight: 1.6 }}>
        {(contract) => <ContractRow key={contract.id ?? "tracked"} contract={contract} progress={widget.showProgress !== false} />}
      </LineList>
    </Panel>
  );
}

// ---------- The tracked one, with the list a tap away ----------

/** Lies over the whole card: a tap anywhere on it. */
const CardTap = styled.button`
  position: absolute;
  inset: 0;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
`;

const Pill = styled.span`
  flex: none;
  padding: 0.1em 0.6em;
  ${tappable}
  color: var(--theme-text);
  font-size: ${fitText(13)};
  font-weight: 600;
  white-space: nowrap;
`;

/** Above the card's own tap area, and larger to hit than it looks, but not down into the button below. */
const BackButton = styled(Pill)`
  position: relative;
  z-index: 1;
  font-family: inherit;
  line-height: inherit;
  cursor: pointer;

  &::after {
    content: "";
    position: absolute;
    inset: -10px -10px -1px;
  }
`.withComponent("button");

const OpenObjective = styled(ObjectiveLine)`
  flex: none;
`;

/** px between where a press starts and ends that makes it a swipe or a scroll, not a tap. */
const TAP_SLOP = 12;

/** Click handlers that let a swipe over the widget (to another page) pass: it isn't a tap. */
function useTaps() {
  const start = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: PointerEvent) => {
    start.current = { x: e.clientX, y: e.clientY };
  };
  const tap = (action: () => void) => (e: MouseEvent) => {
    const from = start.current;
    start.current = null;
    // Without a press there was a key: always meant.
    if (from && e.detail > 0 && Math.hypot(e.clientX - from.x, e.clientY - from.y) > TAP_SLOP) return;
    action();
  };
  return { onPointerDown, tap };
}

/** The tracked contract or one picked from the list, or the list. What is picked is this device's alone, and lasts until the page changes. */
function ContractBrowser({ widget, resolved, live = false }: RendererProps<Contract, ContractResolved>) {
  const { contract: tracked, held, label, time } = resolved;
  const [{ open, id }, setView] = useState<{ open: boolean; id?: string }>({ open: false });
  const { onPointerDown, tap } = useTaps();
  // One that has ended isn't in the list any more: back to the tracked one.
  const picked = id === undefined ? undefined : held.find((c) => c.id === id && !c.tracked);
  const progress = widget.showProgress !== false;
  const compact = widget.look === "compact";

  if (open || (!picked && !tracked)) {
    return (
      <Panel onPointerDown={onPointerDown}>
        {!compact && <ListHead label={label} count={held.length} />}
        <Picker>
          {held.map((c) => (
            <PickRow key={c.id ?? "tracked"} type="button" as={live ? undefined : "div"} data-shown={(picked ? c === picked : c.tracked) || undefined} onClick={live ? tap(() => setView({ open: false, id: c.tracked ? undefined : c.id })) : undefined}>
              <ContractRow contract={c} progress={progress} />
              <Chevron aria-hidden>›</Chevron>
            </PickRow>
          ))}
        </Picker>
      </Panel>
    );
  }

  const cardTap = live && <CardTap type="button" aria-label="Show all contracts" onClick={tap(() => setView({ open: true, id }))} />;
  const count = <Pill>All ({held.length}) ›</Pill>;
  if (!picked) {
    return (
      <Panel onPointerDown={onPointerDown}>
        <TrackedCard widget={widget} contract={tracked!} label={label} time={time} count={count} />
        {cardTap}
      </Panel>
    );
  }
  const back = tracked && (
    <BackButton type="button" disabled={!live} onClick={tap(() => setView({ open: false }))}>
      ‹ Tracked
    </BackButton>
  );
  const figure = progress && picked.total > 0;
  if (compact) {
    return (
      <Panel onPointerDown={onPointerDown}>
        <PanelLine>
          <Title>{picked.title}</Title>
          {figure && (
            <Figure>
              {picked.done}/{picked.total}
            </Figure>
          )}
        </PanelLine>
        <PanelLine>
          {picked.objectives.length > 0 ? <ObjectiveLine>{picked.objectives[0]}</ObjectiveLine> : <span />}
          {back}
        </PanelLine>
        {cardTap}
      </Panel>
    );
  }
  return (
    <Panel onPointerDown={onPointerDown}>
      <PanelLine>
        <PanelTitle>NOT TRACKED</PanelTitle>
        {back}
      </PanelLine>
      <PanelLine>
        <Title>{picked.title}</Title>
        {count}
      </PanelLine>
      <LineList lines={picked.objectives} measureKey={measureKeyOf(widget)} style={{ fontSize: fitText(15) }}>
        {(text, i) => <OpenObjective key={i}>{text}</OpenObjective>}
      </LineList>
      {figure && <ProgressBar done={picked.done} total={picked.total} />}
      {cardTap}
    </Panel>
  );
}

// ---------- The tracked one ----------

function ContractView(props: RendererProps<Contract, ContractResolved>) {
  const { widget, resolved } = props;
  const { contract, held, label, time, emptyText } = resolved;
  const show = widget.show ?? "tracked";
  if (show === "tracked" ? !contract : held.length === 0) {
    return (
      <Panel>
        <PanelEmpty>{emptyText}</PanelEmpty>
      </Panel>
    );
  }
  if (show === "list") return <HeldList {...props} />;
  if (show === "both") return <ContractBrowser {...props} />;
  return (
    <Panel>
      <TrackedCard widget={widget} contract={contract!} label={label} time={time} />
    </Panel>
  );
}

interface TrackedCardProps {
  widget: Contract;
  contract: ContractReading;
  label?: string;
  time?: string;
  /** How many are held, where a tap opens the list. */
  count?: ReactNode;
}

function TrackedCard({ widget, contract, label, time, count }: TrackedCardProps) {
  const progress = widget.showProgress !== false && contract.total > 0;
  if (widget.look === "compact") {
    return (
      <>
        <PanelLine>
          <Title>{contract.title}</Title>
          {progress && (
            <Figure>
              {contract.done}/{contract.total}
            </Figure>
          )}
        </PanelLine>
        {(contract.objective || time || count) && (
          <PanelLine>
            {contract.objective ? <ObjectiveLine>{contract.objective}</ObjectiveLine> : <span />}
            {count ?? (time && <Figure>{time}</Figure>)}
          </PanelLine>
        )}
      </>
    );
  }
  return (
    <>
      {(label || time) && (
        <PanelLine>
          <PanelTitle>{label}</PanelTitle>
          {time && <Figure>{time}</Figure>}
        </PanelLine>
      )}
      {count ? (
        <PanelLine>
          <Title>{contract.title}</Title>
          {count}
        </PanelLine>
      ) : (
        <Title style={{ flex: "none" }}>{contract.title}</Title>
      )}
      {widget.showGiver !== false && contract.giver && <Giver>{contract.giver}</Giver>}
      {contract.objective && <ObjectiveText text={contract.objective} measureKey={measureKeyOf(widget)} />}
      {progress && <ProgressBar done={contract.done} total={contract.total} />}
    </>
  );
}

/** The tracked contract, its current objective and its progress; or all contracts held. */
export const contractKind = defineKind<Contract, ContractResolved>({
  kind: "contract",
  label: "Contract",
  hint: "The tracked contract, or all you hold",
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
    const show = w.show ?? "tracked";
    const held = show === "tracked" || (o.forced && !contract) ? [] : heldContracts(o.forced ? PREVIEW_HELD : readValue(ctx, HELD).value, contract);
    return {
      ...base(contract || held.length > 0 ? "active" : "idle", o, { color: w.color ?? ACTIVE }),
      contract,
      held,
      label: w.label === undefined ? undefined : renderTemplate(w.label, ctx, undefined, true),
      time: left === undefined || w.showTime === false ? undefined : formatDuration(left),
      emptyText: renderTemplate(w.emptyText ?? defaultEmpty(w), ctx, undefined, true),
    };
  },
  states: ["idle", "active"],
  stateLabels: { idle: "None", active: "Contract" },
  Renderer: ContractView,
});
