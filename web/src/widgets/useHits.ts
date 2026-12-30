import { useEffect, useRef, useState } from "react";
import { hitsBetween, type HitPart, type ShipReading } from "../layout/hits";

/** How long a part flashes after its last hit. */
export const HIT_MS = 1000;

/** The parts of the ship to flash now. Without a reading (a preview, or turned off) none are. */
export function useHits(reading: ShipReading | undefined): ReadonlySet<HitPart> {
  const last = useRef<ShipReading | undefined>(undefined);
  const timers = useRef(new Map<HitPart, ReturnType<typeof setTimeout>>());
  const [flashing, setFlashing] = useState<ReadonlySet<HitPart>>(new Set());

  useEffect(() => {
    const hits = last.current && reading ? hitsBetween(last.current, reading) : [];
    last.current = reading;
    if (hits.length === 0) return;
    for (const part of hits) {
      clearTimeout(timers.current.get(part));
      const end = () => setFlashing((now) => new Set([...now].filter((p) => p !== part)));
      timers.current.set(part, setTimeout(end, HIT_MS));
    }
    // The same set while the same parts are hit again: their animation runs on.
    setFlashing((now) => (hits.every((part) => now.has(part)) ? now : new Set([...now, ...hits])));
  }, [reading]);

  useEffect(() => {
    const running = timers.current;
    return () => running.forEach((timer) => clearTimeout(timer));
  }, []);

  return flashing;
}
