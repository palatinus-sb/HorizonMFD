import { describe, expect, it } from "vitest";
import { THEME_PRESETS } from "../layout/presets";
import { themeRef } from "../layout/theme";
import type { Gauge, Layout, TouchButton } from "../layout/types";
import { applyPreset, removeThemeColor, renameThemeColor, setThemeColor, setThemeFromVehicle, themeColorUses } from "./ops";

function layout(theme?: Record<string, string>): Layout {
  return {
    id: "t",
    version: 1,
    name: "T",
    grid: { columns: 4, rows: 2, gap: 8 },
    theme,
    pages: [
      {
        id: "p1",
        name: "One",
        groups: [{ id: "g1", position: { x: 0, y: 0, w: 2, h: 2 }, frame: "line", style: { border: themeRef("brand") } }],
        widgets: [
          {
            id: "w1",
            kind: "touch-button",
            label: "T",
            position: { x: 0, y: 0, w: 1, h: 1 },
            color: themeRef("brand"),
            sublabel: "#123456",
            active: { when: { ref: { section: "s", path: "on" }, op: "truthy" }, color: themeRef("brand") },
          },
          { id: "w2", kind: "gauge", orientation: "horizontal", position: { x: 1, y: 0, w: 3, h: 1 }, value: { section: "s", path: "v", zones: [{ from: 0, to: 1, color: themeRef("standby") }] } },
        ],
      },
    ],
  };
}

describe("theme ops", () => {
  it("sets and clears colors, dropping an empty theme", () => {
    const set = setThemeColor(layout(), "standby", "#f00");
    expect(set.theme).toEqual({ standby: "#f00" });
    const cleared = setThemeColor(set, "standby", undefined);
    expect("theme" in cleared).toBe(false);
    expect(setThemeColor(set, "Not valid", "#f00")).toBe(set);
  });

  it("renames a named color and every reference to it", () => {
    const before = layout({ brand: "#abc" });
    const after = renameThemeColor(before, "brand", "team");
    expect(after.theme).toEqual({ team: "#abc" });
    expect(themeColorUses(after, "team")).toBe(3);
    expect(themeColorUses(after, "brand")).toBe(0);
    const w1 = after.pages[0].widgets[0] as TouchButton;
    expect(w1.sublabel).toBe("#123456");
    // Roles and taken names can't be the target.
    expect(renameThemeColor(before, "brand", "standby")).toBe(before);
    expect(renameThemeColor(layout({ brand: "#abc", team: "#def" }), "brand", "team").theme).toEqual({ brand: "#abc", team: "#def" });
  });

  it("removes a named color, leaving its color where it was used", () => {
    const after = removeThemeColor(layout({ brand: "#abc" }), "brand");
    expect("theme" in after).toBe(false);
    expect((after.pages[0].widgets[0] as TouchButton).color).toBe("#abc");
    expect(after.pages[0].groups[0].style?.border).toBe("#abc");
    // A role reference elsewhere stays.
    expect((after.pages[0].widgets[1] as Gauge).value?.zones?.[0].color).toBe(themeRef("standby"));
  });
});

describe("preset ops", () => {
  it("applies a preset's roles and keeps the named colors", () => {
    const argo = THEME_PRESETS.find((p) => p.id === "argo")!;
    const applied = applyPreset(layout({ brand: "#abc", standby: "#000" }), argo);
    expect(applied.theme?.brand).toBe("#abc");
    expect(applied.theme?.standby).toBe(argo.roles.standby);
    expect(applyPreset(applied, argo)).toBe(applied);
    // The default preset leaves only the named colors.
    expect(applyPreset(applied, THEME_PRESETS[0]).theme).toEqual({ brand: "#abc" });
  });

  it("turns following the ship on and off", () => {
    const on = setThemeFromVehicle(layout(), true);
    expect(on.themeFromVehicle).toBe(true);
    expect(setThemeFromVehicle(on, true)).toBe(on);
    expect("themeFromVehicle" in setThemeFromVehicle(on, false)).toBe(false);
  });
});
