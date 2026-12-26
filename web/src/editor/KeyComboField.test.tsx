// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { KeyCombo } from "../layout/types";
import { KeyComboField } from "./KeyComboField";

afterEach(cleanup);

it("keeps a held modifier when the page renders again while recording, and tells the current owner", () => {
  const value: KeyCombo = { modifiers: [], key: "a" };
  const before = vi.fn();
  const after = vi.fn();
  const { rerender } = render(<KeyComboField value={value} onChange={before} keys={["a", "n"]} />);
  fireEvent.click(screen.getByText("Record key"));
  fireEvent.keyDown(window, { code: "ControlLeft" });
  // The editor renders every second for its live values.
  rerender(<KeyComboField value={value} onChange={after} keys={["a", "n"]} />);
  fireEvent.keyDown(window, { code: "KeyN" });
  expect(before).not.toHaveBeenCalled();
  expect(after.mock.calls).toEqual([[{ modifiers: ["lctrl"], key: "n" }]]);
  expect(screen.getByText("Record key")).toBeTruthy();
});
