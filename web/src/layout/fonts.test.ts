import { describe, expect, it } from "vitest";
import { cleanFont, FONT_PRESETS, layoutFamilyName, layoutFontVars, normalizeFont, widgetFontVars } from "./fonts";
import { normalizeLayout } from "./normalize";

describe("fonts", () => {
  it("keeps a font's valid parts and drops an empty one", () => {
    expect(cleanFont({ family: "Arial", size: 250 })).toEqual({ family: "Arial", size: 200 });
    expect(cleanFont({ size: 100 })).toEqual({ size: 100 });
    expect(cleanFont({ family: "x; color: red" })).toBeUndefined();
    expect(cleanFont({ family: "  " })).toBeUndefined();
    expect(cleanFont({})).toBeUndefined();
  });

  it("warns about what it skips in a saved font", () => {
    const warnings: string[] = [];
    expect(normalizeFont({ family: "a{b}", size: 120 }, "Layout", warnings)).toEqual({ size: 120 });
    expect(normalizeFont("Arial", "Layout", warnings)).toBeUndefined();
    expect(warnings).toHaveLength(2);
  });

  it("gives the layout's font and a widget's own as CSS variables", () => {
    expect(layoutFontVars({ family: "Arial", size: 150 })).toEqual({ "--layout-font": "Arial", "--layout-text-scale": 1.5 });
    expect(widgetFontVars({ size: 80 })).toEqual({ "--widget-text-scale": 0.8 });
    expect(layoutFontVars(undefined)).toEqual({});
  });

  it("names the layout's family", () => {
    expect(layoutFamilyName(undefined)).toBe("System");
    expect(layoutFamilyName({ family: FONT_PRESETS[1].family })).toBe(FONT_PRESETS[1].label);
    expect(layoutFamilyName({ family: "Eurostile" })).toBe("Custom");
  });

  it("loads the layout's and the widgets' fonts", () => {
    const { layout, warnings } = normalizeLayout({
      id: "l",
      version: 2,
      name: "L",
      grid: { columns: 2, rows: 1, gap: 8 },
      font: { family: "Arial", size: 120 },
      pages: [
        {
          id: "p",
          name: "P",
          groups: [],
          widgets: [
            { id: "a", kind: "touch-button", label: "A", position: { x: 0, y: 0, w: 1, h: 1 }, font: { size: 90 } },
            { id: "b", kind: "touch-button", label: "B", position: { x: 1, y: 0, w: 1, h: 1 }, font: { family: "<x>" } },
          ],
        },
      ],
    });
    expect(layout.font).toEqual({ family: "Arial", size: 120 });
    const [a, b] = layout.pages[0].widgets;
    expect("font" in a && a.font).toEqual({ size: 90 });
    expect("font" in b).toBe(false);
    expect(warnings).toHaveLength(1);
  });
});
