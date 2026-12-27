import { describe, expect, it } from "vitest";
import { parseClip } from "./commands";

const position = { x: 0, y: 0, w: 2, h: 2 };
const clip = (groups: unknown[], widgets: unknown[] = []) => parseClip(JSON.stringify({ horizonmfd: "widgets", widgets, groups }));

describe("pasting", () => {
  it("checks groups like a loaded layout's", () => {
    expect(clip([{ id: "g", position, title: { a: 1 }, frame: "wavy", disabledWhen: { all: 1 } }])?.groups).toEqual([{ id: "g", position, frame: "line" }]);
    expect(clip([{ id: "g", position: { ...position, x: 0.5 } }, null, "g"])).toBeNull();
  });

  it("checks widgets too", () => {
    expect(clip([], [{ id: "w", kind: "touch-button", position }])?.widgets).toEqual([{ id: "w", kind: "touch-button", position, label: "" }]);
    expect(clip([], [{ id: "w", kind: "touch-button", position: null }])).toBeNull();
  });

  it("isn't tried with other text", () => {
    expect(parseClip("hello")).toBeNull();
    expect(parseClip("null")).toBeNull();
    expect(parseClip('{"widgets":[]}')).toBeNull();
  });
});
