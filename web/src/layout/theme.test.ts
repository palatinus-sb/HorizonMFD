import { describe, expect, it } from "vitest";
import { normalizeLayout } from "./normalize";
import { colorInputText, customColors, DEFAULT_THEME, parseColorInput, resolveColor, themeKeyOf, themeRef, themeVars } from "./theme";
import type { Layout } from "./types";

const layout: Layout = { id: "t", version: 1, name: "T", grid: { columns: 4, rows: 2, gap: 8 }, pages: [] };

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
    const { layout: normalized, warnings } = normalizeLayout({ ...layout, theme: { standby: "#f00", "Bad Name": "#0f0", brand: 3 } });
    expect(normalized.theme).toEqual({ standby: "#f00" });
    expect(warnings).toHaveLength(2);
    expect(normalizeLayout({ ...layout, theme: "red" }).layout.theme).toBeUndefined();
  });
});
