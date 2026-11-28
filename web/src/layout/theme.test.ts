import { describe, expect, it } from "vitest";
import { removeThemeColor, renameThemeColor, setThemeColor, themeColorUses } from "../editor/ops";
import { normalizeLayout } from "./normalize";
import { colorInputText, customColors, DEFAULT_THEME, parseColorInput, resolveColor, themeKeyOf, themeRef, themeVars } from "./theme";
import type { Gauge, Layout, TouchButton } from "./types";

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

describe("theme", () => {
  it("makes a variable for every role, with the layout's colors over the defaults", () => {
    const vars = themeVars({ standby: "#ff0000", brand: "#00ff00" }) as Record<string, string>;
    expect(vars["--theme-standby"]).toBe("#ff0000");
    expect(vars["--theme-brand"]).toBe("#00ff00");
    expect(vars["--theme-frame"]).toBe(DEFAULT_THEME.frame);
  });

  it("reads and resolves references", () => {
    expect(themeKeyOf("var(--theme-standby)")).toBe("standby");
    expect(themeKeyOf("#fff")).toBeUndefined();
    expect(resolveColor(themeRef("brand"), { brand: "#abc" })).toBe("#abc");
    expect(resolveColor(themeRef("active"), undefined)).toBe(DEFAULT_THEME.active);
    expect(resolveColor(themeRef("missing"), undefined)).toBeUndefined();
    expect(resolveColor("red", undefined)).toBe("red");
  });

  it("shows references by name in color fields, and reads them back", () => {
    expect(colorInputText(themeRef("standby"))).toBe("theme: standby");
    expect(parseColorInput("theme: Standby")).toBe(themeRef("standby"));
    expect(parseColorInput("#ff0000")).toBe("#ff0000");
    expect(parseColorInput("  ")).toBeUndefined();
  });

  it("keeps colors that are no longer roles as named colors, still usable by reference", () => {
    const old = { accent: "#f00", panel: "#111" };
    expect(customColors(old)).toEqual([["accent", "#f00"], ["panel", "#111"]]);
    expect((themeVars(old) as Record<string, string>)["--theme-accent"]).toBe("#f00");
    expect(resolveColor(themeRef("accent"), old)).toBe("#f00");
  });

  it("drops invalid theme entries when normalizing", () => {
    const { layout: normalized, warnings } = normalizeLayout({ ...layout(), theme: { standby: "#f00", "Bad Name": "#0f0", brand: 3 } });
    expect(normalized.theme).toEqual({ standby: "#f00" });
    expect(warnings).toHaveLength(2);
    expect(normalizeLayout({ ...layout(), theme: "red" }).layout.theme).toBeUndefined();
  });
});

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
