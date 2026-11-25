import type { InputAction, Widget } from "../layout/types";

/**
 * Where button presses go. Phase 5 (docs/PLAN.md 2.7) sends them over the viewer hub
 * (`Press` / `Release`); until then they go nowhere.
 */
export interface InputDispatcher {
  press(widget: Widget, action: InputAction): void;
  release(widget: Widget): void;
}

export const noInput: InputDispatcher = {
  press: () => undefined,
  release: () => undefined,
};
