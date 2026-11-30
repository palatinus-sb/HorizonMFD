import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { InputDispatcher, ReleasePress } from "../hub/InputDispatcher";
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

interface Down {
  pointerId: number;
  at: number;
  /** Lets go of the press sent for this pointer, if one was. */
  release: ReleasePress | undefined;
}

/**
 * Pointer handling for buttons and toggles: a press flash, a short vibration where supported, the
 * action sent down and released through the dispatcher, and `onPress` to start the pending state.
 * Widgets with several controls (a rocker's switches) send the action of the part pressed.
 * Inert widgets (disabled, or in a disabled group) ignore presses.
 *
 * The release comes from the press itself, not from `dispatcher`: the viewer may hand in a new
 * dispatcher while a finger is down. A widget that goes away mid-press (another page, a reloaded
 * layout) lets go of it too, so no key stays held.
 */
export function usePress(widget: Widget, inert: boolean, dispatcher: InputDispatcher, onPress: (widget: Widget, part: number) => void) {
  const [pressed, setPressed] = useState(false);
  const [part, setPart] = useState(0);
  const down = useRef<Down | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(
    () => () => {
      clearTimeout(flashTimer.current);
      down.current?.release?.();
      down.current = null;
    },
    [],
  );

  const end = (e: PointerEvent<HTMLElement>) => {
    const current = down.current;
    if (!current || current.pointerId !== e.pointerId) return;
    const held = performance.now() - current.at;
    down.current = null;
    current.release?.();
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setPressed(false), Math.max(0, MIN_FLASH_MS - held));
  };

  const start = (e: PointerEvent<HTMLElement>) => {
    if (inert || down.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    const at = partUnder(e.target);
    e.currentTarget.setPointerCapture(e.pointerId);
    const current: Down = { pointerId: e.pointerId, at: performance.now(), release: undefined };
    down.current = current;
    clearTimeout(flashTimer.current);
    setPart(at);
    setPressed(true);
    navigator.vibrate?.(VIBRATE_MS);
    // Pending first: the dispatcher may reject the press straight away, which cancels it.
    onPress(widget, at);
    const action = actionOf(widget, at);
    if (action) current.release = dispatcher.press(widget, action);
  };

  const handlers = { onPointerDown: start, onPointerUp: end, onPointerCancel: end, onLostPointerCapture: end };
  return { pressed, part, handlers };
}
