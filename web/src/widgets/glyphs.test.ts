import { describe, expect, it } from "vitest";
import { GLYPH_GROUPS, GLYPH_NAMES, glyphGroup, glyphLabel, glyphOffset, isGlyph } from "./glyphs";

describe("the built-in glyphs", () => {
  it("each have a label and sit in exactly one of the picker's groups", () => {
    const grouped = GLYPH_GROUPS.flatMap((g) => g.names);
    expect([...grouped].sort()).toEqual([...GLYPH_NAMES].sort());
    for (const name of GLYPH_NAMES) {
      expect(glyphLabel(name), name).toBeTruthy();
      expect(GLYPH_GROUPS.find((g) => g.names.includes(name))?.group, name).toBe(glyphGroup(name));
    }
    expect(GLYPH_GROUPS.every((g) => g.names.length > 0)).toBe(true);
  });

  it("include the game's power, mode and signature icons", () => {
    for (const name of ["power-weapons", "power-coolers", "power-tractor", "mode-quantum", "sig-ir", "sig-em", "sig-cs"]) expect(isGlyph(name), name).toBe(true);
    expect(isGlyph("nope")).toBe(false);
    expect(isGlyph("toString")).toBe(false);
  });
});

describe("glyph centering offsets", () => {
  it("are pairs of finite numbers, a few units at most", () => {
    for (const name of GLYPH_NAMES) {
      const offset = glyphOffset(name);
      if (offset === undefined) continue;
      expect(offset, name).toHaveLength(2);
      for (const d of offset) expect(Number.isFinite(d) && Math.abs(d) <= 3, name).toBe(true);
    }
  });
});
