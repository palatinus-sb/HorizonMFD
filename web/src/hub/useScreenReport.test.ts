import { describe, expect, it } from "vitest";
import { normalizeScreen } from "./useScreenReport";

describe("normalizeScreen", () => {
  it("puts the short side first, so both orientations match", () => {
    expect(normalizeScreen(844, 390, 3)).toEqual({ screenWidth: 390, screenHeight: 844, pixelRatio: 3 });
    expect(normalizeScreen(390, 844, 3)).toEqual(normalizeScreen(844, 390, 3));
  });

  it("rounds sizes and the pixel ratio", () => {
    expect(normalizeScreen(411.4, 914.6, 2.625049)).toEqual({ screenWidth: 411, screenHeight: 915, pixelRatio: 2.625 });
  });
});
