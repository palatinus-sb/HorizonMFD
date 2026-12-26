import { describe, expect, it } from "vitest";
import {
  aspectMismatch,
  fitBox,
  fitGrid,
  madeForAnother,
  madeForScreen,
  needsRotation,
  newLayoutFor,
  orientationOf,
  rotateDelta,
  rotatedSize,
  slugify,
  uniqueId,
  VIEWER_TOOLBAR_HEIGHT,
} from "./fit";
import { normalizeLayout } from "./normalize";
import type { LayoutTarget } from "./types";

const phone = { width: 390, height: 760, orientation: "portrait" as const };
const tablet = { width: 1180, height: 820, orientation: "landscape" as const };

describe("fitGrid", () => {
  it("fits touch-sized cells", () => {
    expect(fitGrid(phone)).toEqual({ columns: 4, rows: 7, gap: 8 });
    expect(fitGrid(tablet)).toEqual({ columns: 12, rows: 8, gap: 8 });
  });

  it("never goes below the minimum cell size, nor below one cell", () => {
    for (const size of [phone, tablet, { width: 500, height: 300 }]) {
      const { columns, rows, gap } = fitGrid(size);
      expect((size.width - 24 - gap * (columns - 1)) / columns).toBeGreaterThanOrEqual(64);
      expect((size.height - VIEWER_TOOLBAR_HEIGHT - 24 - gap * (rows - 1)) / rows).toBeGreaterThanOrEqual(64);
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
    expect(box.width).toBe(Math.round((390 / (760 - VIEWER_TOOLBAR_HEIGHT)) * 900));
    expect(box.left).toBe(Math.round((1600 - box.width) / 2));
    expect(box.top).toBe(0);
  });

  it("stretches the same phone with browser bars, letterboxes a tablet", () => {
    const fullPhone = { width: 390, height: 844, orientation: "portrait" as const };
    expect(aspectMismatch({ width: 390, height: 700 }, fullPhone)).toBe(false);
    expect(aspectMismatch({ width: 820, height: 1180 }, fullPhone)).toBe(true);
  });
});

describe("madeForScreen", () => {
  it("matches the same screen, either way round", () => {
    expect(madeForScreen(tablet, { width: 820, height: 1180 })).toBe(true);
    expect(madeForScreen(tablet, { width: 1180, height: 820 })).toBe(true);
    expect(madeForScreen(tablet, { width: 824, height: 1176 })).toBe(true);
  });
  it("tells other screens apart", () => {
    expect(madeForScreen(tablet, { width: 390, height: 844 })).toBe(false);
    expect(madeForScreen(tablet, { width: 834, height: 1194 })).toBe(false);
    expect(madeForScreen(undefined, { width: 820, height: 1180 })).toBe(false);
    expect(madeForScreen(tablet, { width: 0, height: 0 })).toBe(false);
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
    expect(slugify("COM1")).toBe("com1-layout");
    expect(slugify("Console")).toBe("console");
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
    expect(layout).toMatchObject({ id: "pad", version: 2, name: "Pad", grid: { columns: 12, rows: 8 }, target: { deviceName: "iPad" } });
    expect(layout.pages).toHaveLength(1);
    expect(normalizeLayout(layout).warnings).toEqual([]);
  });
});

describe("normalizeLayout", () => {
  it("fills in what hand-written files leave out and skips what it can't place", () => {
    const { layout, warnings } = normalizeLayout({
      id: "x",
      version: 3,
      name: "X",
      grid: { columns: 2, rows: 2 },
      pages: [
        {
          widgets: [
            { id: "ok", kind: "label", text: "OK", position: { x: 0, y: 0, w: 1, h: 1 } },
            { id: "out", kind: "label", text: "OUT", position: { x: 1, y: 1, w: 2, h: 1 } },
            { kind: "label", text: "?", position: { x: 0, y: 0, w: 1, h: 1 } },
            { id: "odd", kind: "sparkler", position: { x: 0, y: 0, w: 1, h: 1 } },
          ],
        },
      ],
    });
    expect(layout.grid).toEqual({ columns: 2, rows: 2, gap: 8 });
    expect(layout.pages[0]).toMatchObject({ id: "page-1", name: "Page 1", groups: [] });
    expect(layout.pages[0].widgets.map((w) => w.id)).toEqual(["ok"]);
    expect(warnings).toHaveLength(4);
    expect(warnings[0]).toContain("newer version");
  });

  it("skips widgets made before widget kinds, with one warning, and saves as the current version", () => {
    const { layout, warnings } = normalizeLayout({
      id: "x",
      version: 1,
      name: "X",
      grid: { columns: 4, rows: 2 },
      pages: [
        {
          groups: [{ id: "g", position: { x: 0, y: 0, w: 2, h: 2 }, frame: "line" }],
          widgets: [
            { id: "old1", type: "button", position: { x: 0, y: 0, w: 1, h: 1 }, text: "GEAR" },
            { id: "old2", type: "indicator", position: { x: 1, y: 0, w: 1, h: 1 } },
            { id: "new", kind: "edge-lamp", label: "LAMP", position: { x: 2, y: 0, w: 1, h: 1 } },
          ],
        },
      ],
    });
    expect(layout.pages[0].widgets.map((w) => w.id)).toEqual(["new"]);
    expect(layout.pages[0].groups).toHaveLength(1);
    expect(warnings).toEqual(["Skipped 2 widgets made with an older editor; add them again."]);
    expect(layout.version).toBe(2);
  });

  it("keeps toggles as buttons, and skips the kinds that are gone", () => {
    const active = { when: { ref: { section: "vehicle", path: "on" }, op: "truthy" } };
    const { layout, warnings } = normalizeLayout({
      id: "x",
      version: 2,
      name: "X",
      grid: { columns: 4, rows: 1 },
      pages: [
        {
          widgets: [
            { id: "t", kind: "touch-toggle", label: "GEAR", active, position: { x: 0, y: 0, w: 1, h: 1 } },
            { id: "s", kind: "split-toggle", top: { text: "F" }, bottom: { text: "ON" }, position: { x: 1, y: 0, w: 1, h: 1 } },
            { id: "g", kind: "readout", label: "SPD", position: { x: 2, y: 0, w: 1, h: 1 } },
          ],
        },
      ],
    });
    expect(layout.pages[0].widgets).toMatchObject([
      { id: "t", kind: "touch-button", label: "GEAR", active },
      { id: "s", kind: "split-button" },
    ]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('"g"');
  });

  it("keeps a widget's hiddenWhen, unless it isn't a condition", () => {
    const hiddenWhen = { ref: { section: "vehicle", path: "on" }, op: "truthy" };
    const label = (id: string, x: number, when: unknown) => ({ id, kind: "label", text: id, position: { x, y: 0, w: 1, h: 1 }, hiddenWhen: when });
    const { layout, warnings } = normalizeLayout({
      id: "x",
      version: 2,
      name: "X",
      grid: { columns: 6, rows: 1 },
      pages: [{ widgets: [hiddenWhen, "yes", null, {}, [], { op: "truthy" }].map((when, i) => label(`w${i}`, i, when)) }],
    });
    const [good, ...bad] = layout.pages[0].widgets;
    expect(good.hiddenWhen).toEqual(hiddenWhen);
    expect(bad).toHaveLength(5);
    for (const w of bad) expect("hiddenWhen" in w, w.id).toBe(false);
    expect(warnings).toHaveLength(5);
    expect(warnings[0]).toContain('"w1"');
  });

  it("always has a page", () => {
    expect(normalizeLayout({ id: "x", version: 1, name: "X", pages: [] }).layout.pages).toHaveLength(1);
  });
});

describe("madeForAnother", () => {
  const phone: LayoutTarget = { width: 412, height: 915, orientation: "portrait", deviceId: "dev-1", deviceName: "Pixel" };

  it("is never shown on the device the layout was made for", () => {
    expect(madeForAnother(phone, { width: 1280, height: 800 }, "dev-1")).toBe(false);
  });

  it("compares the whole screen, so browser bars don't count", () => {
    // The same phone, unpaired or reporting other sides (zoom): its shape matches either way round.
    expect(madeForAnother(phone, { width: 420, height: 900 }, null)).toBe(false);
    expect(madeForAnother(phone, { width: 900, height: 420 }, "dev-2")).toBe(false);
  });

  it("is shown on a differently shaped screen", () => {
    expect(madeForAnother(phone, { width: 1280, height: 800 }, "dev-2")).toBe(true);
    expect(madeForAnother(undefined, { width: 1280, height: 800 }, null)).toBe(false);
  });
});
