import { describe, expect, it } from "vitest";
import { lcdColumns, lcdJustified, lcdRow } from "./lcdText";

describe("lcdColumns", () => {
  it("is 16 when the layout doesn't say, and kept between 4 and 40", () => {
    expect(lcdColumns(undefined)).toBe(16);
    expect(lcdColumns(20)).toBe(20);
    expect(lcdColumns(2)).toBe(4);
    expect(lcdColumns(100)).toBe(40);
  });
});

describe("lcdRow", () => {
  const row = (text: string | undefined, align: "left" | "center" | "right") => lcdRow(text, 8, align).join("");

  it("pads the text to the columns by its alignment", () => {
    expect(row("GEAR", "left")).toBe("GEAR    ");
    expect(row("GEAR", "right")).toBe("    GEAR");
    expect(row("GEAR", "center")).toBe("  GEAR  ");
  });

  it("cuts text that doesn't fit, and fills an empty line with spaces", () => {
    expect(row("QUANTUM DRIVE", "left")).toBe("QUANTUM ");
    expect(row(undefined, "left")).toBe("        ");
  });

  it("keeps one character per cell, and the spaces in the text", () => {
    expect(lcdRow("A\nB", 4, "left")).toEqual(["A", " ", "B", " "]);
    expect(row("AB   C", "right")).toBe("  AB   C");
  });
});

describe("lcdJustified", () => {
  const line = (text: string, value: string | undefined) => lcdJustified(text, value, 10, "center").join("");

  it("puts the text at the left and the value at the right edge", () => {
    expect(line("GEAR", "DOWN")).toBe("GEAR  DOWN");
    expect(line("", "87 %")).toBe("      87 %");
  });

  it("keeps the value whole and a space before it, cutting the text", () => {
    expect(line("QUANTUM DRIVE", "87 %")).toBe("QUANT 87 %");
    expect(line("QT", "1234567890AB")).toBe("34567890AB");
  });

  it("is a plain line by its alignment without a value", () => {
    expect(line("GEAR", undefined)).toBe("   GEAR   ");
    expect(line("GEAR", "")).toBe("   GEAR   ");
  });
});
