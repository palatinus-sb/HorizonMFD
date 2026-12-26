import { describe, expect, it } from "vitest";
import { severityOf } from "./severity";

describe("severityOf", () => {
  const body = { cautionBelow: 35, warningBelow: 34, criticalBelow: 32, cautionAbove: 38.5, warningAbove: 40, criticalAbove: 41 };

  it("finds the worst level a reading is past, both ways", () => {
    expect(severityOf(36.6, body)).toBe("normal");
    expect(severityOf(34.5, body)).toBe("caution");
    expect(severityOf(33, body)).toBe("warning");
    expect(severityOf(31, body)).toBe("critical");
    expect(severityOf(39, body)).toBe("caution");
    expect(severityOf(40.5, body)).toBe("warning");
    expect(severityOf(42, body)).toBe("critical");
  });

  it("compares strictly, and skips limits that aren't set", () => {
    expect(severityOf(35, body)).toBe("normal");
    expect(severityOf(-1000, {})).toBe("normal");
    expect(severityOf(10, { warningBelow: 25 })).toBe("warning");
    expect(severityOf(10, { cautionBelow: 50, criticalBelow: 20 })).toBe("critical");
  });

  it("is normal without a number", () => {
    expect(severityOf(undefined, body)).toBe("normal");
  });
});
