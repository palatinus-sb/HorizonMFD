import { describe, expect, it } from "vitest";
import { clampWidth, INSPECTOR_WIDTH, readStoredWidth, storeWidth } from "./panelWidth";

function memory(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
}

describe("panel width", () => {
  it("clamps to the limits and rounds", () => {
    expect(clampWidth(10)).toBe(INSPECTOR_WIDTH.min);
    expect(clampWidth(9999)).toBe(INSPECTOR_WIDTH.max);
    expect(clampWidth(401.6)).toBe(402);
    expect(clampWidth(NaN)).toBe(INSPECTOR_WIDTH.default);
  });

  it("reads the default when nothing (or junk) is stored", () => {
    expect(readStoredWidth(undefined)).toBe(INSPECTOR_WIDTH.default);
    expect(readStoredWidth(memory())).toBe(INSPECTOR_WIDTH.default);
    expect(readStoredWidth(memory({ "sc-data-tunnel.editor.inspectorWidth": "wide" }))).toBe(INSPECTOR_WIDTH.default);
    expect(readStoredWidth(memory({ "sc-data-tunnel.editor.inspectorWidth": "" }))).toBe(INSPECTOR_WIDTH.default);
  });

  it("stores and reads back, clamped", () => {
    const store = memory();
    storeWidth(store, 420);
    expect(readStoredWidth(store)).toBe(420);
    storeWidth(store, 5000);
    expect(readStoredWidth(store)).toBe(INSPECTOR_WIDTH.max);
  });

  it("survives a storage that throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(readStoredWidth(broken)).toBe(INSPECTOR_WIDTH.default);
    expect(() => storeWidth(broken, 400)).not.toThrow();
  });
});
