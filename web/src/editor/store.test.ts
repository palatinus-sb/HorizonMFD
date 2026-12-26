import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Layout } from "../layout/types";
import { addGroup, addPage, addWidget, renamePage, setName } from "./ops";
import { currentPage, isDirty, redo, selectedGroup, selectedGroupIds, selectedIds, selectedWidget, undo, useEditor } from "./store";

function layout(): Layout {
  return { id: "t", version: 1, name: "T", grid: { columns: 4, rows: 3, gap: 8 }, pages: [{ id: "p1", name: "One", groups: [], widgets: [] }] };
}

const state = () => useEditor.getState();
const history = () => useEditor.temporal.getState();

describe("the editor store", () => {
  beforeEach(() => {
    vi.useRealTimers();
    state().load(layout(), '"v1"');
  });

  it("loads with no history and no unsaved changes", () => {
    expect(history().pastStates).toHaveLength(0);
    expect(isDirty(state())).toBe(false);
    expect(state().pageId).toBe("p1");
    expect(state().baseEtag).toBe('"v1"');
  });

  it("undoes and redoes edits; selection isn't history", () => {
    state().apply((l) => addWidget(l, "p1", "touch-button")!.layout);
    state().select("touch-button");
    expect(isDirty(state())).toBe(true);
    expect(history().pastStates).toHaveLength(1);
    undo();
    expect(state().layout!.pages[0].widgets).toHaveLength(0);
    expect(isDirty(state())).toBe(false);
    redo();
    expect(state().layout!.pages[0].widgets).toHaveLength(1);
  });

  it("ignores edits that change nothing", () => {
    state().apply((l) => l);
    expect(history().pastStates).toHaveLength(0);
  });

  it("makes quick changes to one field a single undo step", () => {
    vi.useFakeTimers();
    state().apply((l) => setName(l, "A"), "name");
    state().apply((l) => setName(l, "AB"), "name");
    state().apply((l) => renamePage(l, "p1", "X"), "page");
    expect(history().pastStates).toHaveLength(2);
    vi.advanceTimersByTime(1500);
    state().apply((l) => renamePage(l, "p1", "XY"), "page");
    expect(history().pastStates).toHaveLength(3);
    undo();
    expect(state().layout!.pages[0].name).toBe("X");
    undo();
    expect(state().layout!.name).toBe("AB");
    expect(state().layout!.pages[0].name).toBe("One");
    undo();
    expect(state().layout!.name).toBe("T");
  });

  it("is clean again once saved", () => {
    state().apply((l) => setName(l, "Saved"));
    state().markSaved(state().layout!, '"v2"');
    expect(isDirty(state())).toBe(false);
    expect(state().baseEtag).toBe('"v2"');
  });

  it("works out a layout's JSON once, not on every change in the store", () => {
    state().apply((l) => setName(l, "Edited"));
    expect(isDirty(state())).toBe(true);
    const stringify = vi.spyOn(JSON, "stringify");
    state().select("x");
    expect(isDirty(state())).toBe(true);
    expect(stringify).not.toHaveBeenCalled();
    // The next edit: only the new layout.
    state().apply((l) => setName(l, "T"));
    expect(isDirty(state())).toBe(false);
    expect(stringify).toHaveBeenCalledOnce();
    stringify.mockRestore();
  });

  it("selects one widget, or several with toggleSelect", () => {
    state().apply((l) => addWidget(addWidget(l, "p1", "touch-button")!.layout, "p1", "split-button")!.layout);
    state().select("touch-button");
    expect(selectedWidget(state())!.id).toBe("touch-button");
    state().toggleSelect("split-button");
    expect(selectedIds(state())).toEqual(["touch-button", "split-button"]);
    expect(selectedWidget(state())).toBeUndefined();
    state().toggleSelect("touch-button");
    expect(selectedWidget(state())!.id).toBe("split-button");
    state().toggleSelect("split-button");
    expect(state().selection).toBeNull();
  });

  it("selects a group instead of widgets, and drops the state preview", () => {
    state().apply((l) => addGroup(addWidget(l, "p1", "touch-button")!.layout, "p1", { x: 3, y: 2, w: 1, h: 1 })!.layout);
    state().select("touch-button");
    state().setPreview({ id: "touch-button", state: "pressed" });
    state().selectGroup("group");
    expect(selectedGroup(state())!.id).toBe("group");
    expect(selectedIds(state())).toEqual([]);
    expect(state().preview).toBeNull();
  });

  it("keeps only the selected widgets that still exist after a reload", () => {
    state().apply((l) => addWidget(addWidget(l, "p1", "touch-button")!.layout, "p1", "split-button")!.layout);
    state().selectWidgets(["touch-button", "split-button"]);
    const l = state().layout!;
    state().load({ ...l, pages: [{ ...l.pages[0], widgets: l.pages[0].widgets.filter((w) => w.id === "split-button") }] }, null);
    expect(selectedIds(state())).toEqual(["split-button"]);
  });

  it("adds groups to a multi-selection and takes them out again", () => {
    state().apply((l) => addGroup(addWidget(l, "p1", "touch-button")!.layout, "p1", { x: 3, y: 2, w: 1, h: 1 })!.layout);
    state().select("touch-button");
    state().toggleGroup("group");
    expect(selectedIds(state())).toEqual(["touch-button"]);
    expect(selectedGroupIds(state())).toEqual(["group"]);
    expect(selectedWidget(state())).toBeUndefined();
    // Down to the group alone: it is selected as a group.
    state().toggleSelect("touch-button");
    expect(state().selection).toEqual({ kind: "group", id: "group" });
    // From a group alone, a widget joins it.
    state().toggleSelect("touch-button");
    expect(state().selection).toEqual({ kind: "widgets", ids: ["touch-button"], groups: ["group"] });
    state().toggleGroup("group");
    expect(state().selection).toEqual({ kind: "widgets", ids: ["touch-button"] });
  });

  it("selects a group with its widgets", () => {
    state().apply((l) => addGroup(addWidget(l, "p1", "touch-button")!.layout, "p1", { x: 0, y: 0, w: 4, h: 3 })!.layout);
    state().selectWidgets(["touch-button"], ["group"]);
    expect(state().selection).toEqual({ kind: "widgets", ids: ["touch-button"], groups: ["group"] });
  });

  it("drops groups gone after a reload from a multi-selection", () => {
    state().apply((l) => addGroup(addWidget(l, "p1", "touch-button")!.layout, "p1", { x: 3, y: 2, w: 1, h: 1 })!.layout);
    state().select("touch-button");
    state().toggleGroup("group");
    const l = state().layout!;
    state().load({ ...l, pages: [{ ...l.pages[0], groups: [] }] }, null);
    expect(state().selection).toEqual({ kind: "widgets", ids: ["touch-button"] });
  });

  it("falls back to the first page when the current one is gone", () => {
    state().apply((l) => addPage(l).layout);
    state().setPage("page-2");
    expect(currentPage(state())!.id).toBe("page-2");
    undo();
    expect(currentPage(state())!.id).toBe("p1");
  });
});
