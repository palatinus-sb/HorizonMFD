import { describe, expect, it } from "vitest";
import { pageIndexFromHash } from "./pageHash";

describe("the page in the address", () => {
  const ids = ["flight", "my page", "100%"];
  it("is found by id, then by number", () => {
    expect(pageIndexFromHash("#my%20page", ids)).toBe(1);
    expect(pageIndexFromHash("#3", ids)).toBe(2);
    expect(pageIndexFromHash("", ids)).toBe(0);
    expect(pageIndexFromHash("#9", ids)).toBe(0);
  });
  it("may have a % that isn't an escape", () => {
    expect(pageIndexFromHash("#100%", ids)).toBe(2);
    expect(pageIndexFromHash("#%zz", ids)).toBe(0);
  });
});
