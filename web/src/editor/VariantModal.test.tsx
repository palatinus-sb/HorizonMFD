// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { newLayoutFor } from "../layout/fit";
import { ctxWith } from "../layout/testing";
import type { Layout, Widget, WidgetKind } from "../layout/types";
import type { KindVariant } from "../widgets/kind";
import { KINDS } from "../widgets/registry";
import { designSize } from "./StateStrip";
import { VariantPicker } from "./VariantModal";

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Picker({ kind = "touch-button", onPick }: { kind?: WidgetKind; onPick: (variant: KindVariant<Widget>) => void }) {
  const [selected, setSelected] = useState(0);
  const layout = newLayoutFor("test", "Test", { width: 800, height: 600, orientation: "landscape" });
  return <VariantPicker kind={kind} layout={layout} ctx={ctxWith({})} selected={selected} onSelect={setSelected} onPick={onPick} />;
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

it("draws each activity with its events", async () => {
  render(<Picker kind="activity" onPick={vi.fn()} />);
  expect(rows()).toEqual(["Highlights", "Everything", "Combat", "Contracts and blueprints", "Ship movement"]);
  await userEvent.click(screen.getByRole("option", { name: /^Combat/ }));
  const preview = screen.getByLabelText("Combat preview").textContent;
  expect(preview).toContain("COMBAT");
  expect(preview).toContain("Destroyed");
  expect(preview).not.toContain("Contract");
});

it("previews widgets as square as the layout keeps them", () => {
  const layout: Layout = { id: "l", version: 2, name: "L", grid: { columns: 4, rows: 4, gap: 0 }, target: { width: 400, height: 800, orientation: "portrait" }, pages: [] };
  const size = (kind: WidgetKind, on: boolean, extra: Partial<Widget> = {}) =>
    designSize({ ...layout, squareCells: on }, { id: "w", kind, position: { x: 0, y: 0, w: 2, h: 1 }, ...KINDS[kind].create(), ...extra } as Widget);
  expect(size("touch-button", false)).toEqual({ width: 200, height: 200 });
  expect(size("touch-button", true)).toEqual({ width: 200, height: 100 });
  // Its kind fills its area, or the widget is told to.
  expect(size("gauge", true)).toEqual({ width: 200, height: 200 });
  expect(size("touch-button", true, { square: false })).toEqual({ width: 200, height: 200 });
});
