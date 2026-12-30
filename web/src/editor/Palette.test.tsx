// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KINDS } from "../widgets/registry";
import { Palette } from "./Palette";

afterEach(cleanup);

const onAdd = vi.fn();
const onAddGroup = vi.fn();
const show = () => render(<Palette onAdd={onAdd} onAddGroup={onAddGroup} />).container;
const headings = () => screen.queryAllByRole("heading").map((h) => h.textContent);
const names = (container: HTMLElement) => [...container.querySelectorAll("button")].map((b) => (b.dataset.kind ? KINDS[b.dataset.kind as keyof typeof KINDS].label : "Group"));
const search = (text: string) => userEvent.type(screen.getByRole("searchbox", { name: "Search widgets" }), text);

describe("the widget list", () => {
  it("has every widget, by name under its heading", () => {
    const container = show();
    expect(headings()).toEqual(["Frames", "Controls", "Readouts", "Ship & player"]);
    expect(names(container)).toHaveLength(Object.keys(KINDS).length + 1);
    const status = names(container).slice(-10);
    expect(status).toEqual(["Activity", "Contract", "Heading", "Injuries", "Loadout", "Location", "Quantum travel", "Shields", "Vital", "Weapons"]);
  });

  it("finds widgets by name first, then by what they show and their variants", async () => {
    const container = show();
    await search("lo");
    expect(headings()).toEqual([]);
    expect(names(container).slice(0, 2)).toEqual(["Loadout", "Location"]);
    for (const [text, name] of [["hull", "Shields"], ["oxygen", "Vital"], ["frame around", "Group"]]) {
      await userEvent.clear(screen.getByRole("searchbox"));
      await search(text);
      expect(names(container), text).toContain(name);
    }
  });

  it("says when nothing matches, and Escape brings the whole list back", async () => {
    const container = show();
    await search("zzz");
    expect(names(container)).toEqual([]);
    expect(screen.getByText("No widget matches.")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(headings()).toHaveLength(4);
  });

  it("adds what is found, and keeps the search", async () => {
    const container = show();
    await search("shields");
    await userEvent.click(screen.getByRole("button", { name: /^Shields/ }));
    expect(onAdd).toHaveBeenLastCalledWith("shield");
    expect(names(container)[0]).toBe("Shields");
    await userEvent.clear(screen.getByRole("searchbox"));
    await search("group");
    await userEvent.click(screen.getByRole("button", { name: /^Group/ }));
    expect(onAddGroup).toHaveBeenCalledTimes(1);
  });
});
