import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { InputDispatcher } from "../hub/InputDispatcher";
import type { Widget } from "../layout/types";

/** A press shows for at least this long, so a quick tap is still visible. */
const MIN_FLASH_MS = 120;
const VIBRATE_MS = 12;

/**
 * Pointer handling for buttons and toggles: a press flash, a short vibration where supported, the
 * action sent down and released through the dispatcher, and `onPress` to start the pending state.
 * Inert widgets (disabled, or in a disabled group) ignore presses.
 */
export function usePress(widget: Widget, inert: boolean, dispatcher: InputDispatcher, onPress: (widget: Widget) => void) {
  const [pressed, setPressed] = useState(false);
  const down = useRef<{ pointerId: number; at: number } | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(flashTimer.current), []);

  const end = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (!down.current || down.current.pointerId !== e.pointerId) return;
      const held = performance.now() - down.current.at;
      down.current = null;
      dispatcher.release(widget);
      clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setPressed(false), Math.max(0, MIN_FLASH_MS - held));
    },
    [dispatcher, widget],
  );

  const start = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (inert || down.current || (e.pointerType === "mouse" && e.button !== 0)) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      down.current = { pointerId: e.pointerId, at: performance.now() };
      clearTimeout(flashTimer.current);
      setPressed(true);
      navigator.vibrate?.(VIBRATE_MS);
      // Pending first: the dispatcher may reject the press straight away, which cancels it.
      onPress(widget);
      if (widget.action) dispatcher.press(widget, widget.action);
    },
    [inert, dispatcher, widget, onPress],
  );

  const handlers = useMemo(
    () => ({ onPointerDown: start, onPointerUp: end, onPointerCancel: end, onLostPointerCapture: end }),
    [start, end],
  );
  return { pressed, handlers };
}
