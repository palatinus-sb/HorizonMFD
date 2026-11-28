import { describe, expect, it } from "vitest";
import { iconImage, imageUrl } from "./icons";
import { layoutUsesImage } from "../widgets/registry";
import type { IconRef, Layout } from "./types";

describe("icons", () => {
  it("reads the image name, and ignores odd values", () => {
    expect(iconImage({ image: "gear.png" })).toBe("gear.png");
    expect(iconImage("⚙" as unknown as IconRef)).toBeUndefined();
    expect(iconImage({ image: "" })).toBeUndefined();
    expect(iconImage({ image: 3 } as unknown as IconRef)).toBeUndefined();
    expect(iconImage(null)).toBeUndefined();
  });

  it("builds the image's address", () => {
    expect(imageUrl("gear.png")).toBe("/images/gear.png");
  });

  it("finds images used by widgets and their states", () => {
    const layout: Layout = {
      id: "l",
      version: 1,
      name: "L",
      grid: { columns: 2, rows: 2, gap: 8 },
      pages: [
        {
          id: "p",
          name: "P",
          groups: [],
          widgets: [
            { id: "a", kind: "touch-button", label: "A", position: { x: 0, y: 0, w: 1, h: 1 }, icon: { image: "a.png" } },
            { id: "b", kind: "icon-lamp", position: { x: 1, y: 0, w: 1, h: 1 }, icon: { image: "b.png" } },
          ],
        },
      ],
    };
    expect(layoutUsesImage(layout, "a.png")).toBe(true);
    expect(layoutUsesImage(layout, "b.png")).toBe(true);
    expect(layoutUsesImage(layout, "c.png")).toBe(false);
  });
});
