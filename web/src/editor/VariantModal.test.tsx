// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { newLayoutFor } from "../layout/fit";
import { ctxWith } from "../layout/testing";
import type { Widget } from "../layout/types";
import type { KindVariant } from "../widgets/kind";
import { VariantPicker } from "./VariantModal";

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Picker({ onPick }: { onPick: (variant: KindVariant<Widget>) => void }) {
  const [selected, setSelected] = useState(0);
  const layout = newLayoutFor("test", "Test", { width: 800, height: 600, orientation: "landscape" });
  return <VariantPicker kind="touch-button" layout={layout} ctx={ctxWith({})} selected={selected} onSelect={setSelected} onPick={onPick} />;
}

/** The list's rows by their first line, with the separator. */
const rows = () => [...screen.getByRole("listbox").children].map((row) => row.firstChild?.textContent);

it("lists label matches first and the rest under a separator, and adds the best one on Enter", async () => {
  const onPick = vi.fn();
  render(<Picker onPick={onPick} />);
  const search = screen.getByRole("textbox", { name: "Search the variants" });
  await userEvent.type(search, "light");
  expect(rows()).toEqual(["Ship lights", "Light amplification", "Flight ready", "Advanced flight HUD", "Flight mode", "Flashlight"]);

  await userEvent.clear(search);
  await userEvent.type(search, "flight");
  expect(rows().slice(0, 4)).toEqual(["Flight ready", "Advanced flight HUD", "Flight mode", "Other matches"]);
  expect(rows()).toContain("Landing gear");

  await userEvent.clear(search);
  await userEvent.type(search, "qdrive{Enter}");
  expect(rows()).toEqual(["Quantum drive: engage"]);
  expect(onPick.mock.calls[0][0].id).toBe("quantum-engage");
});
