import { describe, expect, it } from "vitest";
import { applyPreset, removeThemeColor, renameThemeColor, setThemeColor, themeColorUses } from "../editor/ops";
import { normalizeLayout } from "./normalize";
import { colorInputText, DEFAULT_THEME, parseColorInput, resolveColor, THEME_PRESETS, themeKeyOf, themeRef, themeVars } from "./theme";
import type { Layout } from "./types";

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
            type: "button",
            position: { x: 0, y: 0, w: 1, h: 1 },
            style: { background: themeRef("brand"), border: "#123456" },
            states: { active: { when: { ref: { section: "s", path: "a" }, op: "truthy" }, style: { glow: themeRef("brand") } } },
          },
          { id: "w2", type: "bar", position: { x: 1, y: 0, w: 3, h: 1 }, binding: { section: "s", path: "v", zones: [{ from: 0, to: 1, color: themeRef("accent") }] } },
        ],
      },
    ],
  };
}

describe("theme", () => {
  it("makes a variable for every role, with the layout's colors over the defaults", () => {
    const vars = themeVars({ accent: "#ff0000", brand: "#00ff00" }) as Record<string, string>;
    expect(vars["--theme-accent"]).toBe("#ff0000");
    expect(vars["--theme-brand"]).toBe("#00ff00");
    expect(vars["--theme-panel"]).toBe(DEFAULT_THEME.panel);
  });

  it("reads and resolves references", () => {
    expect(themeKeyOf("var(--theme-accent)")).toBe("accent");
    expect(themeKeyOf("#fff")).toBeUndefined();
    expect(resolveColor(themeRef("brand"), { brand: "#abc" })).toBe("#abc");
    expect(resolveColor(themeRef("active"), undefined)).toBe(DEFAULT_THEME.active);
    expect(resolveColor(themeRef("missing"), undefined)).toBeUndefined();
    expect(resolveColor("red", undefined)).toBe("red");
  });

  it("shows references by name in color fields, and reads them back", () => {
    expect(colorInputText(themeRef("accent"))).toBe("theme: accent");
    expect(parseColorInput("theme: Accent")).toBe(themeRef("accent"));
    expect(parseColorInput("#ff0000")).toBe("#ff0000");
    expect(parseColorInput("  ")).toBeUndefined();
  });

  it("drops invalid theme entries when normalizing", () => {
    const { layout: normalized, warnings } = normalizeLayout({ ...layout(), theme: { accent: "#f00", "Bad Name": "#0f0", brand: 3 } });
    expect(normalized.theme).toEqual({ accent: "#f00" });
    expect(warnings).toHaveLength(2);
    expect(normalizeLayout({ ...layout(), theme: "red" }).layout.theme).toBeUndefined();
  });
});

describe("theme ops", () => {
  it("sets and clears colors, dropping an empty theme", () => {
    const set = setThemeColor(layout(), "accent", "#f00");
    expect(set.theme).toEqual({ accent: "#f00" });
    const cleared = setThemeColor(set, "accent", undefined);
    expect("theme" in cleared).toBe(false);
    expect(setThemeColor(set, "Not valid", "#f00")).toBe(set);
  });

  it("applies a preset's roles and keeps the named colors", () => {
    const amber = THEME_PRESETS.find((p) => p.id === "amber")!;
    const applied = applyPreset(layout({ brand: "#abc", accent: "#000" }), amber);
    expect(applied.theme?.brand).toBe("#abc");
    expect(applied.theme?.accent).toBe(amber.roles.accent);
    // The default preset leaves only the named colors.
    const reset = applyPreset(applied, THEME_PRESETS[0]);
    expect(reset.theme).toEqual({ brand: "#abc" });
  });

  it("renames a named color and every reference to it", () => {
    const before = layout({ brand: "#abc" });
    const after = renameThemeColor(before, "brand", "team");
    expect(after.theme).toEqual({ team: "#abc" });
    expect(themeColorUses(after, "team")).toBe(3);
    expect(themeColorUses(after, "brand")).toBe(0);
    const w1 = after.pages[0].widgets[0];
    expect(w1.style?.border).toBe("#123456");
    // Roles and taken names can't be the target.
    expect(renameThemeColor(before, "brand", "accent")).toBe(before);
    expect(renameThemeColor(layout({ brand: "#abc", team: "#def" }), "brand", "team").theme).toEqual({ brand: "#abc", team: "#def" });
  });

  it("removes a named color, leaving its color where it was used", () => {
    const after = removeThemeColor(layout({ brand: "#abc" }), "brand");
    expect("theme" in after).toBe(false);
    expect(after.pages[0].widgets[0].style?.background).toBe("#abc");
    expect(after.pages[0].groups[0].style?.border).toBe("#abc");
    // A role reference elsewhere stays.
    expect(after.pages[0].widgets[1].binding?.zones?.[0].color).toBe(themeRef("accent"));
  });
});
