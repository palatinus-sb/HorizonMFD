import { describe, expect, it } from "vitest";
import { panelMode } from "./modes";

describe("panelMode", () => {
  it("is the layout when nothing is selected", () => {
    expect(panelMode(null)).toBe("layout");
    expect(panelMode({ kind: "widgets", ids: [] })).toBe("layout");
  });

  it("tells one widget from several", () => {
    expect(panelMode({ kind: "widgets", ids: ["a"] })).toBe("widget");
    expect(panelMode({ kind: "widgets", ids: ["a", "b"] })).toBe("selection");
  });

  it("is the group for a selected group", () => {
    expect(panelMode({ kind: "group", id: "g" })).toBe("group");
  });
});
