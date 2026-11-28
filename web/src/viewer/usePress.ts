import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { InputDispatcher } from "../hub/InputDispatcher";
import type { Widget } from "../layout/types";
import { actionOf } from "../widgets/registry";

/** A press shows for at least this long, so a quick tap is still visible. */
const MIN_FLASH_MS = 120;
const VIBRATE_MS = 12;

/** The part of a widget a pointer went down on: the nearest `data-part` (a rocker's switch), else 0. */
function partUnder(target: EventTarget | null): number {
  const element = target instanceof Element ? target.closest<HTMLElement>("[data-part]") : null;
  const part = Number(element?.dataset.part);
  return Number.isInteger(part) && part >= 0 ? part : 0;
}

/**
 * Pointer handling for buttons and toggles: a press flash, a short vibration where supported, the
 * action sent down and released through the dispatcher, and `onPress` to start the pending state.
 * Widgets with several controls (a rocker's switches) send the action of the part pressed.
 * Inert widgets (disabled, or in a disabled group) ignore presses.
 */
export function usePress(widget: Widget, inert: boolean, dispatcher: InputDispatcher, onPress: (widget: Widget, part: number) => void) {
  const [pressed, setPressed] = useState(false);
  const [part, setPart] = useState(0);
  const down = useRef<{ pointerId: number; at: number } | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(flashTimer.current), []);

  const end = (e: PointerEvent<HTMLElement>) => {
    if (!down.current || down.current.pointerId !== e.pointerId) return;
    const held = performance.now() - down.current.at;
    down.current = null;
    dispatcher.release(widget);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setPressed(false), Math.max(0, MIN_FLASH_MS - held));
  };

  const start = (e: PointerEvent<HTMLElement>) => {
    if (inert || down.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    const at = partUnder(e.target);
    e.currentTarget.setPointerCapture(e.pointerId);
    down.current = { pointerId: e.pointerId, at: performance.now() };
    clearTimeout(flashTimer.current);
    setPart(at);
    setPressed(true);
    navigator.vibrate?.(VIBRATE_MS);
    // Pending first: the dispatcher may reject the press straight away, which cancels it.
    onPress(widget, at);
    const action = actionOf(widget, at);
    if (action) dispatcher.press(widget, action);
  };

  const handlers = { onPointerDown: start, onPointerUp: end, onPointerCancel: end, onLostPointerCapture: end };
  return { pressed, part, handlers };
}
