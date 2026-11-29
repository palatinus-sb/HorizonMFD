import { describe, expect, it } from "vitest";
import { moveBy, moveTo, removeAt, replaceAt } from "./listOps";

describe("list edits", () => {
  const list = ["a", "b", "c"];

  it("replace, remove and move items without changing the list given", () => {
    expect(replaceAt(list, 1, "x")).toEqual(["a", "x", "c"]);
    expect(removeAt(list, 0)).toEqual(["b", "c"]);
    expect(moveBy(list, 0, 1)).toEqual(["b", "a", "c"]);
    expect(moveBy(list, 2, -1)).toEqual(["a", "c", "b"]);
    expect(list).toEqual(["a", "b", "c"]);
  });

  it("leave the list as it was at the ends and for unknown indexes", () => {
    expect(moveBy(list, 0, -1)).toEqual(list);
    expect(moveBy(list, 2, 1)).toEqual(list);
    expect(replaceAt(list, 5, "x")).toEqual(list);
    expect(removeAt(list, 5)).toEqual(list);
  });

  it("move an item to any place, as when dragged there", () => {
    expect(moveTo(list, 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveTo(list, 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveTo(list, 1, 1)).toEqual(list);
    expect(moveTo(list, 0, 3)).toEqual(list);
    expect(list).toEqual(["a", "b", "c"]);
  });
});
