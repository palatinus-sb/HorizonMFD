import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createThrottle } from "./useThrottled";

describe("createThrottle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("passes the first value at once, then at most one per interval, ending on the latest", () => {
    const seen: number[] = [];
    const t = createThrottle<number>(200, (v) => seen.push(v));
    t.push(1);
    expect(seen).toEqual([1]);

    // 10 Hz input for half a second.
    for (let i = 2; i <= 6; i++) {
      vi.advanceTimersByTime(100);
      t.push(i);
    }
    vi.advanceTimersByTime(200);
    // 2 and 4 are the latest when the interval is up (200, 400 ms); 6 comes last. 3 and 5 are skipped.
    expect(seen).toEqual([1, 2, 4, 6]);
  });

  it("passes a value at once after a quiet spell", () => {
    const seen: number[] = [];
    const t = createThrottle<number>(200, (v) => seen.push(v));
    t.push(1);
    vi.advanceTimersByTime(1000);
    t.push(2);
    expect(seen).toEqual([1, 2]);
  });

  it("sends nothing more once disposed", () => {
    const seen: number[] = [];
    const t = createThrottle<number>(200, (v) => seen.push(v));
    t.push(1);
    t.push(2);
    t.dispose();
    vi.advanceTimersByTime(500);
    expect(seen).toEqual([1]);
  });
});
