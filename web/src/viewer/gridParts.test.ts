import { describe, expect, it } from "vitest";
import type { Widget } from "../layout/types";
import type { Resolved } from "../widgets/kind";
import { cellStyle, squareCells } from "./gridParts";

// 4 × 2 cells, 10 px outer edges and 8 px between cells.
const gutters = { columns: [10, 8, 8, 8, 10], rows: [10, 8, 10] };
const resolved = {} as Resolved;
const widget = (x: number, y: number, w: number, h: number) => ({ id: "w", kind: "touch-button", position: { x, y, w, h } }) as Widget;

describe("squareCells", () => {
  it("takes the smaller side of the cells", () => {
    // Cells 100 × 60 px: squares of 60.
    expect(squareCells({ width: 444, height: 148 }, gutters, true)?.side).toBe(60);
    expect(squareCells({ width: 444, height: 148 }, gutters, false)).toBeNull();
    expect(squareCells({ width: 0, height: 0 }, gutters, true)).toBeNull();
  });

  it("sizes a widget to its square cells and the gutters between them, centered", () => {
    const square = squareCells({ width: 444, height: 148 }, gutters, true);
    expect(cellStyle(widget(1, 0, 2, 2), resolved, square)).toMatchObject({ width: 128, height: 128, justifySelf: "center", alignSelf: "center" });
    expect(cellStyle(widget(0, 0, 1, 1), resolved, null)).not.toHaveProperty("width");
  });

  it("lets screens and texts fill their area, and each widget override its kind", () => {
    const square = squareCells({ width: 444, height: 148 }, gutters, true);
    const memo = { ...widget(1, 0, 2, 2), kind: "memo" } as Widget;
    expect(cellStyle(memo, resolved, square)).not.toHaveProperty("width");
    expect(cellStyle({ ...memo, square: true }, resolved, square)).toMatchObject({ width: 128, height: 128 });
    expect(cellStyle({ ...widget(1, 0, 2, 2), square: false }, resolved, square)).not.toHaveProperty("width");
  });
});

describe("cellStyle fonts", () => {
  it("puts a widget's own font on its cell", () => {
    const fonted = { ...widget(0, 0, 1, 1), font: { family: "Arial", size: 120 } } as Widget;
    expect(cellStyle(fonted, resolved)).toMatchObject({ "--widget-font": "Arial", "--widget-text-scale": 1.2 });
    expect(cellStyle(widget(0, 0, 1, 1), resolved)).not.toHaveProperty("--widget-font");
  });
});
