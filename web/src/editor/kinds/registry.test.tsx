// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ctxWith } from "../../layout/testing";
import type { Activity, Label, Widget, WidgetKind } from "../../layout/types";
import { KINDS } from "../../widgets/registry";
import { formOf, KIND_FORMS } from "./registry";

const ctx = ctxWith({ vehicle: {} });
const kinds = Object.keys(KINDS) as WidgetKind[];
const newWidget = (kind: WidgetKind) => ({ id: "w", kind, position: { x: 0, y: 0, w: 2, h: 2 }, ...KINDS[kind].create() }) as Widget;

beforeEach(() => {
  // The schema and key names: still loading.
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the settings forms", () => {
  it.each(kinds)("shows a new %s's Look and Data tabs", (kind) => {
    const widget = newWidget(kind);
    const { Look, Data, Action } = formOf(widget);
    for (const Tab of [Look, Data, Action]) {
      if (!Tab) continue;
      const { container, unmount } = render(<Tab widget={widget} ctx={ctx} onPatch={() => {}} />);
      expect(container.querySelector("h3")).not.toBeNull();
      unmount();
    }
  });

  it("gives a rocker an Action tab of its own, one per switch", () => {
    expect(kinds.filter((kind) => KIND_FORMS[kind].Action)).toEqual(["rocker"]);
  });

  it("stores the picked events only when they aren't the default ones", async () => {
    const onPatch = vi.fn();
    const widget = newWidget("activity") as Activity;
    const { Data } = formOf(widget);
    const { rerender } = render(<Data widget={widget} ctx={ctx} onPatch={onPatch} />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Injuries" }));
    const types = ["contract", "vehicle", "blueprint", "hangar"];
    expect(onPatch).toHaveBeenLastCalledWith({ types }, "types");
    rerender(<Data widget={{ ...widget, types }} ctx={ctx} onPatch={onPatch} />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Injuries" }));
    expect(onPatch).toHaveBeenLastCalledWith({ types: undefined }, "types");
  });

  it("fills in the events of a preset, and says when they match none", async () => {
    const onPatch = vi.fn();
    const widget = newWidget("activity") as Activity;
    const { Data } = formOf(widget);
    const { rerender } = render(<Data widget={widget} ctx={ctx} onPatch={onPatch} />);
    const pick = async (from: string, to: string) => {
      expect(screen.getAllByText(from).length).toBeGreaterThan(0);
      await userEvent.click(screen.getByRole("combobox", { name: "Preset" }));
      await userEvent.click(await screen.findByTitle(to));
    };
    await pick("Highlights", "Combat");
    expect(onPatch).toHaveBeenLastCalledWith({ types: ["injury", "vehicle"] }, "types");
    rerender(<Data widget={{ ...widget, types: ["zone"] }} ctx={ctx} onPatch={onPatch} />);
    await pick("Custom", "Highlights");
    expect(onPatch).toHaveBeenLastCalledWith({ types: undefined }, "types");
  });

  it("passes on what's typed as a patch", async () => {
    const onPatch = vi.fn();
    const widget: Label = { id: "w", kind: "label", position: { x: 0, y: 0, w: 1, h: 1 }, text: "A" };
    const { Look } = formOf(widget);
    render(<Look widget={widget} ctx={ctx} onPatch={onPatch} />);
    await userEvent.type(screen.getByDisplayValue("A"), "B");
    expect(onPatch).toHaveBeenLastCalledWith({ text: "AB" }, "text");
  });
});
