import { useLayoutEffect, useRef } from "react";

/** The smallest the text is shrunk to, as a part of its size. */
export const MIN_FIT_SCALE = 0.3;
/** Halvings of the search: 1/128 of the range is finer than a pixel at any widget text size. */
const STEPS = 7;

/** Whether the text is wider or taller than the box's content area (1 px of slack for rounding). */
function overflows(box: HTMLElement, text: HTMLElement): boolean {
  const style = getComputedStyle(box);
  const width = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const height = box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  return text.scrollWidth > width + 1 || text.scrollHeight > height + 1;
}

/**
 * Shrinks a text to fit its box: sets `--fit-scale` (MIN_FIT_SCALE–1) on the text element, the
 * largest at which it overflows neither way. The text's font size multiplies by `var(--fit-scale, 1)`.
 * Measured again when `measureKey` changes (the text, wrapping, size) and when the box is resized. Set on the
 * element directly, so measuring never re-renders. Off, the variable is removed.
 */
export function useFitText<B extends HTMLElement, T extends HTMLElement>(enabled: boolean, measureKey: string) {
  const boxRef = useRef<B>(null);
  const textRef = useRef<T>(null);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const text = textRef.current;
    if (!box || !text) return;
    if (!enabled) {
      text.style.removeProperty("--fit-scale");
      return;
    }
    const fit = () => {
      text.style.setProperty("--fit-scale", "1");
      if (!overflows(box, text)) return;
      let low = MIN_FIT_SCALE;
      let high = 1;
      for (let i = 0; i < STEPS; i++) {
        const mid = (low + high) / 2;
        text.style.setProperty("--fit-scale", String(mid));
        if (overflows(box, text)) high = mid;
        else low = mid;
      }
      text.style.setProperty("--fit-scale", String(low));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, [enabled, measureKey]);

  return { boxRef, textRef };
}
