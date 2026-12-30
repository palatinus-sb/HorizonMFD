import styled from "@emotion/styled";
import type { CSSProperties } from "react";
import { describeInjuries, injuriesOf, type Injury } from "../layout/injuries";
import { ARMOR_SLOTS, loadoutOf, type ArmorSlot, type ArmorWeight, type CarriedItem, type LoadoutReading } from "../layout/loadout";
import { renderTemplate } from "../layout/template";
import type { Loadout, ValueRef } from "../layout/types";
import { readValue } from "../layout/values";
import { BodyFigure, FIGURE_LINE, SEVERITY_COLORS, type FigurePart, type PartLook } from "./bodyFigure";
import { INJURIES_SOURCE, PREVIEW_INJURIES } from "./injuries";
import { ACTIVE, base, defineKind, STANDBY, type RendererProps, type Resolved } from "./kind";
import { fitPx, fitText, LineList, Panel, PanelEmpty, PanelTitle } from "./parts";

// What the player wears and carries: the armor on a figure and by name, the weapons and tools with
// what is on them, and the supplies.

const SOURCE: ValueRef = { section: "log_loadout", path: "" };

export const DEFAULT_EMPTY = "NO GEAR";
export const DEFAULT_FIGURE = STANDBY;

const SLOT_LABELS: Record<ArmorSlot, string> = { helmet: "Helmet", torso: "Torso", arms: "Arms", legs: "Legs", backpack: "Backpack", undersuit: "Undersuit" };
const WEIGHT_LETTERS: Record<ArmorWeight, string> = { light: "L", medium: "M", heavy: "H" };

/** What each piece covers. */
const COVERS: Record<Exclude<ArmorSlot, "undersuit">, FigurePart[]> = {
  helmet: ["head"],
  torso: ["torso"],
  arms: ["leftArm", "rightArm"],
  legs: ["rightLeg", "leftLeg"],
  backpack: ["backpack"],
};
/** Their weights stand across, so that from the helmet down they go left, right, left, right. */
const ACROSS: readonly ArmorSlot[] = ["helmet", "torso"];

const WORN = "color-mix(in srgb, var(--figure) 82%, var(--theme-background))";
const UNDERSUIT = "color-mix(in srgb, var(--figure) 20%, transparent)";

/** What the editor's preview shows. */
const PREVIEW: LoadoutReading = {
  armor: {
    helmet: { name: "Morozov-SH Helmet", weight: "heavy", stowed: false },
    torso: { name: "Morozov-SH Core", weight: "heavy", stowed: false },
    arms: { name: "ORC-mkX Arms", weight: "medium", stowed: false },
    backpack: { name: "CSP-68L Backpack", weight: "light", stowed: false },
    undersuit: { name: "Odyssey II Undersuit", stowed: false },
  },
  items: [
    { name: "P4-AR Rifle", inHand: true, parts: ["Magazine", "Reflex sight"] },
    { name: "Multi-Tool", inHand: false, parts: ["Tractor beam"] },
  ],
  supplies: [
    { name: "Rifle magazine", count: 4 },
    { name: "MedPen", count: 2 },
  ],
};

interface LoadoutResolved extends Resolved {
  label?: string;
  loadout?: LoadoutReading;
  /** To mark on the figure; none when not asked to. */
  injuries: Injury[];
  emptyText: string;
}

/** The blocks under each other, or side by side in a wide, flat cell. */
const Blocks = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: ${fitPx(8)};
  min-height: 0;

  @container (min-aspect-ratio: 9 / 5) {
    flex-direction: row;
    gap: ${fitPx(18)};
  }
`;

/** Rows of the names, em of the list's font: with the slot over the name, or before it. */
const STACKED_ROW = 2.3;
const FLAT_ROW = 1.5;
const listHeight = (rows: number, em: number) => `calc(${rows} * ${em} * ${fitText(14)} + ${rows - 1} * ${fitPx(3)})`;

const ArmorBox = styled.div`
  --figure-line: ${FIGURE_LINE};
  display: flex;
  flex: 0 1 ${listHeight(ARMOR_SLOTS.length, STACKED_ROW)};
  gap: ${fitPx(14)};
  min-width: 0;
  min-height: 0;

  &[data-show="names"] {
    flex-basis: ${listHeight(ARMOR_SLOTS.length, FLAT_ROW)};
  }
  &[data-show="figure"] {
    flex: 1 1 0;
    justify-content: center;
  }
  @container (min-aspect-ratio: 9 / 5) {
    &[data-show] {
      flex: 1 1 0;
    }
  }
  & > svg {
    flex: none;
    max-width: 50%;
    height: 100%;
  }
  &[data-show="figure"] > svg {
    max-width: 100%;
  }
`;

const Piece = styled.div`
  display: flex;
  flex: none;
  align-items: center;
  gap: ${fitPx(8)};
  height: ${STACKED_ROW}em;
  min-width: 0;
  line-height: 1.2;

  &[data-flat="true"] {
    height: ${FLAT_ROW}em;
  }
`;

const PieceText = styled.div`
  flex: 1;
  min-width: 0;

  [data-flat="true"] > & {
    display: flex;
    align-items: baseline;
    gap: ${fitPx(8)};
  }
`;

const Slot = styled.div`
  flex: none;
  color: var(--theme-muted);
  font-size: ${fitText(11)};

  [data-flat="true"] & {
    width: 6em;
  }
`;

const Line = styled.div`
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;

  &[data-none="true"] {
    color: var(--theme-muted);
  }
`;

const Weight = styled.span`
  box-sizing: border-box;
  flex: none;
  width: 1.7em;
  border: 1px solid var(--theme-muted);
  border-radius: 3px;
  font-size: ${fitText(11)};
  font-weight: 700;
  line-height: 1.4;
  text-align: center;
`;

const ITEM_ROW = 2.3;

const GearBox = styled.div`
  display: flex;
  /* Two items' room at least, which it shares with the armor in a low cell. */
  flex: 1 1 ${listHeight(2, ITEM_ROW)};
  flex-direction: column;
  gap: ${fitPx(6)};
  min-width: 0;
  min-height: 0;

  * + & {
    padding-top: ${fitPx(8)};
    border-top: 1px solid var(--theme-frame);
  }
  @container (min-aspect-ratio: 9 / 5) {
    flex: 1 1 0;

    * + & {
      padding-top: 0;
      border-top: 0;
    }
  }
`;

/** A weapon or tool, with a bar in front that is lit while it is in the hand. */
const Item = styled.div`
  box-sizing: border-box;
  flex: none;
  height: ${ITEM_ROW}em;
  padding-left: ${fitPx(8)};
  border-left: ${fitPx(3)} solid var(--theme-frame);
  line-height: 1.2;

  &[data-in-hand="true"] {
    border-color: var(--widget-color);
  }
`;

const ItemHead = styled.div`
  display: flex;
  align-items: baseline;
  gap: ${fitPx(8)};
  font-weight: 600;

  & > :first-child {
    flex: 1;
  }
  [data-in-hand="true"] > & {
    color: var(--widget-color);
  }
`;

const InHand = styled.span`
  flex: none;
  font-size: ${fitText(11)};
  font-weight: 400;
`;

const Parts = styled(Line)`
  color: var(--theme-muted);
  font-size: ${fitText(12)};
`;

/** Rows of supplies next to other gear. */
const SUPPLY_ROWS = 3;

const Supplies = styled.div`
  display: flex;
  flex: 0 1 auto;
  flex-wrap: wrap;
  align-content: flex-start;
  gap: ${fitPx(5)};
  min-height: 0;
  max-height: calc(${SUPPLY_ROWS} * ${fitText(22)} + ${SUPPLY_ROWS - 1} * ${fitPx(5)});
  overflow: hidden;

  &:only-child {
    flex: 1;
    max-height: none;
  }
`;

const Chip = styled.span`
  box-sizing: border-box;
  max-width: 100%;
  height: ${fitText(22)};
  overflow: hidden;
  padding: 0 ${fitPx(7)};
  border: 1px solid var(--theme-frame);
  border-radius: 3px;
  color: var(--theme-muted);
  font-size: ${fitText(13)};
  line-height: calc(${fitText(22)} - 2px);
  white-space: nowrap;
  text-overflow: ellipsis;

  & > b {
    color: var(--theme-text);
    font-variant-numeric: tabular-nums;
  }
`;

/** The armor in words, for screen readers. */
function describe(armor: LoadoutReading["armor"]): string {
  const worn = ARMOR_SLOTS.flatMap((slot) => {
    const piece = armor[slot];
    return piece ? [`${SLOT_LABELS[slot].toLowerCase()}${piece.weight ? ` ${piece.weight}` : ""}${piece.stowed ? " (not worn)" : ""}`] : [];
  });
  return worn.length > 0 ? `Armor: ${worn.join(", ")}` : "No armor";
}

/** Whether the undersuit shows: worn, with a piece over it missing. */
function suitShows(armor: LoadoutReading["armor"]): boolean {
  return armor.undersuit !== undefined && !(armor.torso && armor.arms && armor.legs);
}

/** The figure's parts: filled where a piece is worn, with its weight beside the first part it covers. Injured ones have a thick outline. Parts without either have none. */
function armorLooks(armor: LoadoutReading["armor"], injuries: Injury[]): Partial<Record<FigurePart, PartLook>> {
  const looks: Partial<Record<FigurePart, PartLook>> = {};
  for (const [slot, parts] of Object.entries(COVERS) as [keyof typeof COVERS, FigurePart[]][]) {
    const piece = armor[slot];
    parts.forEach((part, i) => {
      if (piece && !piece.stowed) looks[part] = { fill: WORN, label: i === 0 && piece.weight ? WEIGHT_LETTERS[piece.weight] : undefined, labelAcross: ACROSS.includes(slot) };
      else if (piece) looks[part] = { dashed: true };
    });
  }
  for (const { part, severity } of injuries) looks[part] = { ...looks[part], line: SEVERITY_COLORS[severity], bold: true, dashed: false };
  return looks;
}

function ArmorNames({ armor, flat, measureKey }: { armor: LoadoutReading["armor"]; flat: boolean; measureKey: string }) {
  return (
    <LineList lines={ARMOR_SLOTS} measureKey={`${measureKey} ${flat}`} style={{ lineHeight: flat ? FLAT_ROW : STACKED_ROW }}>
      {(slot) => {
        const piece = armor[slot];
        return (
          <Piece key={slot} data-flat={flat || undefined}>
            <PieceText>
              <Slot>
                {SLOT_LABELS[slot]}
                {piece?.stowed && !flat && ", not worn"}
              </Slot>
              <Line data-none={!piece || piece.stowed || undefined}>
                {piece?.name ?? "—"}
              </Line>
            </PieceText>
            {piece?.stowed && flat && <Slot style={{ width: "auto" }}>not worn</Slot>}
            {piece?.weight && <Weight title={piece.weight}>{WEIGHT_LETTERS[piece.weight]}</Weight>}
          </Piece>
        );
      }}
    </LineList>
  );
}

function CarriedLine({ item }: { item: CarriedItem }) {
  return (
    <Item data-in-hand={item.inHand || undefined}>
      <ItemHead>
        <Line>{item.name}</Line>
        {item.inHand && <InHand>IN HAND</InHand>}
      </ItemHead>
      <Parts>{item.parts.join(" · ")}</Parts>
    </Item>
  );
}

function LoadoutView({ widget, resolved }: RendererProps<Loadout, LoadoutResolved>) {
  const { label, loadout, injuries, emptyText } = resolved;
  const title = label && <PanelTitle style={{ flex: "none" }}>{label}</PanelTitle>;
  if (!loadout) {
    return (
      <Panel>
        {title}
        <PanelEmpty>{emptyText}</PanelEmpty>
      </Panel>
    );
  }
  const { armor, items, supplies } = loadout;
  const show = widget.armor ?? "both";
  const measureKey = `${widget.font?.size ?? ""}`;
  const weapons = widget.showWeapons !== false && items.length > 0;
  const chips = widget.showSupplies !== false && supplies.length > 0;
  return (
    <Panel style={{ "--figure": widget.figureColor ?? DEFAULT_FIGURE } as CSSProperties}>
      {title}
      <Blocks>
        {widget.showArmor !== false && (
          <ArmorBox data-show={show}>
            {show !== "names" && <BodyFigure parts={armorLooks(armor, injuries)} description={injuries.length > 0 ? `${describe(armor)}. ${describeInjuries(injuries)}` : describe(armor)} suit={suitShows(armor) ? UNDERSUIT : undefined} backpack={armor.backpack !== undefined} labels={show === "figure"} />}
            {show !== "figure" && <ArmorNames armor={armor} flat={show === "names"} measureKey={measureKey} />}
          </ArmorBox>
        )}
        {(weapons || chips) && (
          <GearBox>
            {weapons && (
              <LineList lines={items} measureKey={measureKey} style={{ lineHeight: ITEM_ROW, minHeight: `${ITEM_ROW}em` }}>
                {(item, i) => <CarriedLine key={i} item={item} />}
              </LineList>
            )}
            {chips && (
              <Supplies>
                {supplies.map((supply) => (
                  <Chip key={supply.name}>
                    <b>{supply.count}</b> {supply.name}
                  </Chip>
                ))}
              </Supplies>
            )}
          </GearBox>
        )}
      </Blocks>
    </Panel>
  );
}

/** The armor, weapons and supplies the player has on them. */
export const loadoutKind = defineKind<Loadout, LoadoutResolved>({
  kind: "loadout",
  label: "Loadout",
  hint: "Your armor, weapons and supplies",
  group: "status",
  text: "sans",
  square: false,
  size: { w: 3, h: 4 },
  create: () => ({ label: "LOADOUT" }),
  name: (w) => w.label ?? "Loadout",
  resolve: (w, ctx, o) => {
    const loadout = o.forced === undefined ? loadoutOf(readValue(ctx, SOURCE).value) : o.forced === "active" ? PREVIEW : undefined;
    return {
      ...base(loadout ? "active" : "idle", o, { color: w.color ?? ACTIVE }),
      label: w.label === undefined ? undefined : renderTemplate(w.label, ctx, undefined, true),
      loadout,
      injuries: !w.markInjuries ? [] : o.forced ? PREVIEW_INJURIES : injuriesOf(readValue(ctx, INJURIES_SOURCE).value),
      emptyText: renderTemplate(w.emptyText ?? DEFAULT_EMPTY, ctx, undefined, true),
    };
  },
  states: ["idle", "active"],
  stateLabels: { idle: "None", active: "Equipped" },
  Renderer: LoadoutView,
});
