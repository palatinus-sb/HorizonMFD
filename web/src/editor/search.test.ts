import { describe, expect, it } from "vitest";
import { searchItems, type SearchText } from "./search";

const ITEMS: SearchText[] = [
  { label: "Flight ready", keywords: "v_flightready", group: "Flight" },
  { label: "Landing gear", keywords: "v_toggle_landing_system", group: "Flight" },
  { label: "Ship lights", keywords: "v_lights", group: "Ship" },
  { label: "Night vision", keywords: "v_light_amplification_toggle", group: "Ship" },
  { label: "Flashlight", keywords: "toggle_flashlight", group: "Player" },
];

function find(search: string) {
  const { byLabel, others } = searchItems(ITEMS, search, (item) => item);
  return [byLabel.map((i) => i.label), others.map((i) => i.label)];
}

describe("searchItems", () => {
  it("puts labels with a word that starts so first, then other labels, then the rest apart", () => {
    expect(find("light")).toEqual([["Ship lights", "Flight ready", "Flashlight"], ["Night vision"]]);
  });

  it("finds a group by the start of its words only", () => {
    expect(find("flight")).toEqual([["Flight ready"], ["Landing gear"]]);
    expect(find("play")).toEqual([[], ["Flashlight"]]);
    expect(find("layer")).toEqual([[], []]);
  });

  it("needs every word, wherever each is", () => {
    expect(find("gear land")).toEqual([["Landing gear"], []]);
    expect(find("Ship  AMPLIF")).toEqual([[], ["Night vision"]]);
    expect(find("gear lights")).toEqual([[], []]);
  });

  it("finds everything, in order, without a search", () => {
    expect(find(" ")).toEqual([ITEMS.map((i) => i.label), []]);
  });
});
