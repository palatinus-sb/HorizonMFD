import { describe, expect, it } from "vitest";
import { readHidden, storeHidden } from "./hiddenSections";

const KEY = "horizonmfd.debug.hiddenSections";

function memory(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
}

describe("hidden debug sections", () => {
  it("reads none when nothing (or junk) is stored", () => {
    expect(readHidden(undefined)).toEqual([]);
    expect(readHidden(memory())).toEqual([]);
    expect(readHidden(memory({ [KEY]: "not json" }))).toEqual([]);
    expect(readHidden(memory({ [KEY]: '{"a":1}' }))).toEqual([]);
  });

  it("keeps only the names", () => {
    expect(readHidden(memory({ [KEY]: '["vehicle", 3, null, "events"]' }))).toEqual(["vehicle", "events"]);
  });

  it("stores and reads back", () => {
    const store = memory();
    storeHidden(store, new Set(["vehicle", "events"]));
    expect(readHidden(store)).toEqual(["vehicle", "events"]);
    storeHidden(store, []);
    expect(readHidden(store)).toEqual([]);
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
    expect(readHidden(broken)).toEqual([]);
    expect(() => storeHidden(broken, ["vehicle"])).not.toThrow();
  });
});
