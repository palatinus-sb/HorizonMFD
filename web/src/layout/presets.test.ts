import { describe, expect, it } from "vitest";
import { applyPreset, setThemeFromVehicle } from "../editor/ops";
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
