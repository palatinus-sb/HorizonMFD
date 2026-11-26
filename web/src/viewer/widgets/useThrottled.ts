import { useEffect, useMemo, useState } from "react";

/**
 * Passes values on at most once per `intervalMs`: the first at once, later ones when the interval
 * is up, and always the latest one in the end. Telemetry arrives ~10 times a second; readouts that
 * change that often are hard to read.
 */
export interface Throttle<T> {
  push(value: T): void;
  dispose(): void;
}

export function createThrottle<T>(intervalMs: number, emit: (value: T) => void, now: () => number = Date.now): Throttle<T> {
  let lastEmit = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let latest: T;

  const flush = () => {
    timer = null;
    lastEmit = now();
    emit(latest);
  };

  return {
    push(value) {
      latest = value;
      if (timer !== null) return;
      const wait = lastEmit + intervalMs - now();
      if (wait <= 0) flush();
      else timer = setTimeout(flush, wait);
    },
    dispose() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}

/** `value`, updated at most once per `intervalMs`; 0 passes every value straight through. */
export function useThrottled<T>(value: T, intervalMs: number): T {
  const [shown, setShown] = useState(value);
  const throttle = useMemo(() => (intervalMs > 0 ? createThrottle<T>(intervalMs, setShown) : null), [intervalMs]);
  useEffect(() => () => throttle?.dispose(), [throttle]);
  useEffect(() => {
    throttle?.push(value);
  }, [throttle, value]);
  return throttle ? shown : value;
}
