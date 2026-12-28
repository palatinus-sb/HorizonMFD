import { describe, expect, it } from "vitest";
import { effectiveTheme, presetForManufacturer, THEME_PRESETS, vehicleMatch } from "./presets";
import { ctxWith } from "./testing";
import { THEME_ROLES } from "./theme";
import type { Layout } from "./types";

const layout = (theme?: Record<string, string>, themeFromVehicle?: boolean): Layout => ({
  id: "t",
  version: 1,
  name: "T",
  grid: { columns: 1, rows: 1, gap: 8 },
  pages: [],
  theme,
  ...(themeFromVehicle ? { themeFromVehicle } : {}),
});

/** How different two colors look: their distance in OKLab, where 0.02 is barely visible. */
function distance(a: string, b: string): number {
  const lab = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(...p.map((v, i) => v - q[i]));
}

const id = (text: string) => presetForManufacturer(text)?.id;

describe("theme presets", () => {
  it("each has every role, a unique id, and match words (but Default)", () => {
    const ids = new Set(THEME_PRESETS.map((p) => p.id));
    expect(ids.size).toBe(THEME_PRESETS.length);
    for (const p of THEME_PRESETS) {
      expect(Object.keys(p.roles).sort()).toEqual([...THEME_ROLES].sort());
      if (p.id !== "default") expect(p.match.length).toBeGreaterThan(0);
    }
  });

  it("tell a light that is on from plain text and from one at rest", () => {
    for (const { id, roles } of THEME_PRESETS) {
      expect(distance(roles.active, roles.text), `${id}: active and text`).toBeGreaterThan(0.1);
      expect(distance(roles.active, roles.standby), `${id}: active and standby`).toBeGreaterThan(0.1);
    }
  });

  it("match a manufacturer's name or code, whole words only", () => {
    expect(id("Drake Interplanetary")).toBe("drake");
    expect(id("DRAK")).toBe("drake");
    expect(id("DRAK_Cutlass_Black")).toBe("drake");
    expect(id("Roberts Space Industries")).toBe("rsi");
    expect(id("Musashi Industrial and Starflight Concern")).toBe("misc");
    expect(id("MISC")).toBe("misc");
    expect(id("Gatac Manufacture")).toBe("gatac");
    expect(id("XNAA_SanTokYai")).toBe("aopoa");
    expect(id("Consolidated Outland")).toBe("consolidated-outland");
    expect(id("miscellaneous")).toBeUndefined();
    expect(id("Tumbril")).toBeUndefined();
    expect(id("")).toBeUndefined();
  });

  it("read the ship from telemetry: the manufacturer, else the class name, else the name", () => {
    expect(vehicleMatch(ctxWith({}))).toEqual({ source: undefined, preset: undefined });
    expect(vehicleMatch(ctxWith({ vehicle: { state: { manufacturer: "Origin Jumpworks GmbH" } } })).preset?.id).toBe("origin");
    const byClass = vehicleMatch(ctxWith({ vehicle: { state: { manufacturer: "", class_name: "ANVL_Hornet_F7C_Mk2" } } }));
    expect(byClass).toMatchObject({ source: "ANVL_Hornet_F7C_Mk2", preset: { id: "anvil" } });
    const byName = vehicleMatch(ctxWith({ vehicle: { state: { manufacturer: "Unknown Co", class_name: "", name: "Drake Cutlass Black" } } }));
    expect(byName).toMatchObject({ source: "Drake Cutlass Black", preset: { id: "drake" } });
    expect(vehicleMatch(ctxWith({ vehicle: { state: { manufacturer: "Tumbril" } } }))).toEqual({ source: "Tumbril", preset: undefined });
    // A flat section (a proto source that leaves out the frame) still matches.
    expect(vehicleMatch(ctxWith({ vehicle: { manufacturer: "RSI" } })).preset?.id).toBe("rsi");
  });
});

describe("effectiveTheme", () => {
  const drake = ctxWith({ vehicle: { state: { manufacturer: "Drake Interplanetary" } } });

  it("is the layout's own theme unless it follows the ship", () => {
    const own = { standby: "#123456" };
    expect(effectiveTheme(layout(own), drake)).toBe(own);
    expect(effectiveTheme(layout(own, true), ctxWith({}))).toBe(own);
    expect(effectiveTheme(null, drake)).toBeUndefined();
  });

  it("is the ship's preset with the layout's named colors, when it follows the ship", () => {
    const drakePreset = THEME_PRESETS.find((p) => p.id === "drake")!;
    const theme = effectiveTheme(layout({ standby: "#123456", brand: "#abc" }, true), drake);
    expect(theme).toEqual({ ...drakePreset.roles, brand: "#abc" });
  });
});
