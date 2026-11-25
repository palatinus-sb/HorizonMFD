import { describe, expect, it } from "vitest";
import {
  aspectMismatch,
  fitBox,
  fitGrid,
  needsRotation,
  newLayoutFor,
  orientationOf,
  rotateDelta,
  rotatedSize,
  slugify,
  uniqueId,
} from "./fit";
import { normalizeLayout } from "./normalize";

const phone = { width: 390, height: 760, orientation: "portrait" as const };
const tablet = { width: 1180, height: 820, orientation: "landscape" as const };

describe("fitGrid", () => {
  it("fits touch-sized cells", () => {
    expect(fitGrid(phone)).toEqual({ columns: 4, rows: 8, gap: 8 });
    expect(fitGrid(tablet)).toEqual({ columns: 12, rows: 8, gap: 8 });
  });

  it("never goes below the minimum cell size, nor below one cell", () => {
    for (const size of [phone, tablet, { width: 500, height: 300 }]) {
      const { columns, rows, gap } = fitGrid(size);
      expect((size.width - 24 - gap * (columns - 1)) / columns).toBeGreaterThanOrEqual(64);
      expect((size.height - 24 - gap * (rows - 1)) / rows).toBeGreaterThanOrEqual(64);
    }
    expect(fitGrid({ width: 50, height: 50 })).toMatchObject({ columns: 1, rows: 1 });
  });
});

describe("fitBox", () => {
  it("fills without a target or with a similar shape", () => {
    expect(fitBox({ width: 400, height: 800 }, undefined)).toEqual({ left: 0, top: 0, width: 400, height: 800 });
    expect(fitBox({ width: 400, height: 760 }, phone)).toEqual({ left: 0, top: 0, width: 400, height: 760 });
    expect(aspectMismatch({ width: 400, height: 760 }, phone)).toBe(false);
  });

  it("letterboxes another shape, centered", () => {
    const box = fitBox({ width: 1600, height: 900 }, phone);
    expect(aspectMismatch({ width: 1600, height: 900 }, phone)).toBe(true);
    expect(box.height).toBe(900);
    expect(box.width).toBe(Math.round((390 / 760) * 900));
    expect(box.left).toBe(Math.round((1600 - box.width) / 2));
    expect(box.top).toBe(0);
  });

  it("stretches the same phone with browser bars, letterboxes a tablet", () => {
    const fullPhone = { width: 390, height: 844, orientation: "portrait" as const };
    expect(aspectMismatch({ width: 390, height: 700 }, fullPhone)).toBe(false);
    expect(aspectMismatch({ width: 820, height: 1180 }, fullPhone)).toBe(true);
  });
});

describe("rotation", () => {
  it("turns a touch device held the other way, never a PC", () => {
    expect(needsRotation(tablet, { width: 390, height: 760 }, true)).toBe(true);
    expect(needsRotation(tablet, { width: 760, height: 390 }, true)).toBe(false);
    expect(needsRotation(tablet, { width: 390, height: 760 }, false)).toBe(false);
    expect(needsRotation(undefined, { width: 390, height: 760 }, true)).toBe(false);
    expect(needsRotation(phone, { width: 0, height: 0 }, true)).toBe(false);
  });

  it("swaps the size, and maps a swipe into the turned page", () => {
    expect(rotatedSize({ width: 390, height: 760 })).toEqual({ width: 760, height: 390 });
    // Down the screen is along the page; to the right on the screen is up the page.
    expect(rotateDelta(0, 100)).toEqual({ dx: 100, dy: -0 });
    expect(rotateDelta(100, 0)).toEqual({ dx: 0, dy: -100 });
  });
});

describe("ids", () => {
  it("slugifies names and avoids taken ids", () => {
    expect(slugify("My iPad – landscape!")).toBe("my-ipad-landscape");
    expect(slugify("Ünïcödé")).toBe("unicode");
    expect(slugify("***")).toBe("layout");
    expect(slugify("x".repeat(100))).toHaveLength(56);
    expect(uniqueId("pad", ["pad", "pad-2"])).toBe("pad-3");
    expect(uniqueId("pad", [])).toBe("pad");
  });

  it("knows the orientation", () => {
    expect(orientationOf(phone)).toBe("portrait");
    expect(orientationOf(tablet)).toBe("landscape");
  });
});

describe("newLayoutFor", () => {
  it("builds an empty, valid layout for the screen", () => {
    const layout = newLayoutFor("pad", "Pad", { ...tablet, deviceName: "iPad" });
    expect(layout).toMatchObject({ id: "pad", version: 1, name: "Pad", grid: { columns: 12, rows: 8 }, target: { deviceName: "iPad" } });
    expect(layout.pages).toHaveLength(1);
    expect(normalizeLayout(layout).warnings).toEqual([]);
  });
});

describe("normalizeLayout", () => {
  it("fills in what hand-written files leave out and skips what it can't place", () => {
    const { layout, warnings } = normalizeLayout({
      id: "x",
      version: 2,
      name: "X",
      grid: { columns: 2, rows: 2 },
      pages: [
        {
          widgets: [
            { id: "ok", type: "label", position: { x: 0, y: 0, w: 1, h: 1 } },
            { id: "out", type: "label", position: { x: 1, y: 1, w: 2, h: 1 } },
            { type: "label", position: { x: 0, y: 0, w: 1, h: 1 } },
          ],
        },
      ],
    });
    expect(layout.grid).toEqual({ columns: 2, rows: 2, gap: 8 });
    expect(layout.pages[0]).toMatchObject({ id: "page-1", name: "Page 1", groups: [] });
    expect(layout.pages[0].widgets.map((w) => w.id)).toEqual(["ok"]);
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toContain("newer version");
  });

  it("always has a page", () => {
    expect(normalizeLayout({ id: "x", version: 1, name: "X", pages: [] }).layout.pages).toHaveLength(1);
  });
});
