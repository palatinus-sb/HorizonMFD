import { useLayoutEffect, useRef, useState } from "react";

/** Slack for rounding, in lines. */
const SLACK = 0.05;

/**
 * How many whole lines of its text size fit a box, so none is shown half. The box sets the font size
 * and line height its lines have, and gets its height from its surroundings, not from them. Measured again when it's
 * resized or `measureKey` changes (what sets the text size). Infinity until it's known.
 */
export function useLineRoom<T extends HTMLElement>(measureKey = "") {
  const boxRef = useRef<T>(null);
  const [room, setRoom] = useState(Infinity);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => {
      const style = getComputedStyle(box);
      const line = parseFloat(style.lineHeight);
      const gap = parseFloat(style.rowGap) || 0;
      const lines = (parseFloat(style.height) + gap) / (line + gap);
      if (Number.isFinite(lines)) setRoom(Math.floor(lines + SLACK));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [measureKey]);

  return { boxRef, room };
}
