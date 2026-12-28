import { describe, expect, it } from "vitest";
import { KINDS, resolveWidget, widgetActions, widgetName } from "../widgets/registry";
import { evaluate } from "./conditions";
import { normalizeLayout } from "./normalize";
import { ctxWith } from "./testing";
import type { Condition, Page, Widget, WidgetKind } from "./types";

const position = { x: 0, y: 0, w: 1, h: 1 };
const ctx = ctxWith({ vehicle: { fuel: 1 } });
const layoutOf = (page: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  normalizeLayout({ id: "l", version: 2, name: "L", grid: { columns: 4, rows: 4, gap: 8 }, pages: [{ id: "p", name: "P", groups: [], widgets: [], ...page }], ...extra });
const widgetsOf = (...widgets: unknown[]) => layoutOf({ widgets });
const pageOf = (result: { layout: { pages: Page[] } }) => result.layout.pages[0];

/** What the viewer and the editor do with every widget, outside its error boundary. */
function use(widget: Widget) {
  resolveWidget(widget, ctx);
  widgetName(widget);
  widgetActions(widget);
  if (widget.hiddenWhen) evaluate(widget.hiddenWhen, ctx);
}

describe("widgets from a hand-written layout", () => {
  it.each(Object.keys(KINDS) as WidgetKind[])("makes a bare %s usable", (kind) => {
    const result = widgetsOf({ id: "w", kind, position });
    expect(pageOf(result).widgets).toHaveLength(1);
    use(pageOf(result).widgets[0]);
  });

  it.each(Object.keys(KINDS) as WidgetKind[])("keeps a new %s as it is, without a warning", (kind) => {
    const widget = { id: "w", kind, position, ...KINDS[kind].create() };
    const result = widgetsOf(widget);
    expect(result.warnings).toEqual([]);
    expect(pageOf(result).widgets).toEqual([widget]);
  });

  const variants = Object.values(KINDS).flatMap((def) => (def.variants ?? []).map((v) => ({ kind: def.kind, id: v.id, own: v.create() })));
  it.each(variants)("keeps a ready-made $kind ($id) as it is, without a warning", ({ kind, own }) => {
    const widget = { id: "w", kind, position, ...own };
    const result = widgetsOf(widget);
    expect(result.warnings).toEqual([]);
    expect(pageOf(result).widgets).toEqual([widget]);
  });

  it("fills in parts with the wrong shape", () => {
    const { widgets } = pageOf(
      widgetsOf(
        { id: "a", kind: "rocker", position, switches: [{}, null, { label: 3 }] },
        { id: "b", kind: "lcd", position: { ...position, x: 1 }, lines: ["one"] },
        { id: "c", kind: "memo", position: { ...position, x: 2 }, lines: "text" },
        { id: "d", kind: "split-button", position: { ...position, x: 3 }, top: "FAULT" },
      ),
    );
    expect(widgets[0]).toMatchObject({ switches: [{ label: "" }, { label: "" }, { label: "" }] });
    expect(widgets[1]).toMatchObject({ lines: ["one", ""] });
    expect(widgets[2]).toMatchObject({ lines: [{ text: "" }] });
    expect(widgets[3]).toMatchObject({ top: { text: "" }, bottom: { text: "" } });
    widgets.forEach(use);
  });

  it("drops conditions that aren't ones, wherever they are, and says so", () => {
    const good: Condition = { ref: { section: "vehicle", path: "fuel" }, op: "truthy" };
    const { layout, warnings } = widgetsOf(
      { id: "a", kind: "touch-button", position, label: "A", active: { when: "on", color: "red" }, processing: { when: good }, hiddenWhen: null },
      { id: "b", kind: "toggle", position: { ...position, x: 1 }, on: { all: "x" }, processing: { not: 1 } },
      { id: "c", kind: "memo", position: { ...position, x: 2 }, lines: [{ text: "M", when: { op: "==" } }] },
    );
    expect(layout.pages[0].widgets).toEqual([
      { id: "a", kind: "touch-button", position, label: "A", active: { color: "red" }, processing: { when: good } },
      { id: "b", kind: "toggle", position: { ...position, x: 1 } },
      { id: "c", kind: "memo", position: { ...position, x: 2 }, lines: [{ text: "M" }] },
    ]);
    expect(warnings).toHaveLength(5);
    expect(warnings.join()).toContain("active.when");
  });

  it("leaves labels for the values “on” and “when” alone", () => {
    const value = { section: "vehicle", path: "fuel", format: { enumLabels: { on: "ON", when: "NOW" } } };
    const { layout, warnings } = widgetsOf({ id: "g", kind: "gauge", position, orientation: "horizontal", value });
    expect(warnings).toEqual([]);
    expect(layout.pages[0].widgets[0]).toMatchObject({ value });
  });

  it("completes key actions, and drops what isn't one", () => {
    const { widgets } = pageOf(
      widgetsOf(
        { id: "a", kind: "touch-button", position, label: "A", action: { kind: "tap", keys: { key: "n" } } },
        { id: "b", kind: "touch-button", position: { ...position, x: 1 }, label: "B", action: { kind: "sequence", steps: "n" } },
        { id: "c", kind: "rocker", position: { ...position, x: 2 }, switches: [{ label: "C", action: { kind: "explode" } }] },
      ),
    );
    expect(widgets[0]).toMatchObject({ action: { kind: "tap", keys: { modifiers: [], key: "n" } } });
    expect(widgets[1]).not.toHaveProperty("action");
    expect(widgets.slice(1).flatMap(widgetActions)).toEqual([]);
  });

  it("keeps a sequence's game actions, and drops one with a step that is neither or both", () => {
    const keys = { modifiers: [], key: "n" };
    const button = (id: string, x: number, ...steps: unknown[]) => ({ id, kind: "touch-button", position: { ...position, x }, label: id, action: { kind: "sequence", steps } });
    const { widgets } = pageOf(
      widgetsOf(
        button("a", 0, { action: "v_master_mode_set_scm" }, { keys, delayMs: 500 }),
        button("b", 1, { action: "v_lights", holdMs: 200, delayMs: 5 }),
        button("c", 2, { action: "v_lights", keys }),
        button("d", 3, { delayMs: 5 }),
      ),
    );
    expect(widgets.map((w) => widgetActions(w)[0])).toEqual([
      { kind: "sequence", steps: [{ action: "v_master_mode_set_scm", delayMs: 0 }, { keys, delayMs: 500 }] },
      { kind: "sequence", steps: [{ action: "v_lights", holdMs: 200, delayMs: 5 }] },
      undefined,
      undefined,
    ]);
  });

  it("keeps a button's on and off actions, and drops the button's action when one can't be read", () => {
    const pair = { kind: "scAction", action: "v_lights_on", offAction: "v_lights_off", onWhen: { ref: { section: "vehicle", path: "state.lights_enabled" }, op: "truthy" } };
    const button = (x: number, action: unknown) => ({ id: `b${x}`, kind: "touch-button", position: { ...position, x }, label: "B", action });
    const { widgets } = pageOf(widgetsOf(button(0, pair), button(1, { ...pair, offAction: 5 }), button(2, { ...pair, onWhen: { op: "truthy" } })));
    expect(widgets.map((w) => widgetActions(w)[0])).toEqual([pair, undefined, undefined]);
  });

  it("skips one it can't work out instead of failing the page", () => {
    const { layout, warnings } = widgetsOf(
      { id: "bad", kind: "touch-button", position, label: "A", namedValues: [], sublabel: { nested: true } },
      { id: "ok", kind: "label", position: { ...position, x: 1 }, text: "T" },
    );
    expect(layout.pages[0].widgets.map((w) => w.id)).toEqual(["ok"]);
    expect(warnings.join()).toContain('"bad"');
  });
});

describe("places on the grid", () => {
  it("skips what has no whole cells inside it", () => {
    const at = (id: string, position: unknown) => ({ id, kind: "label", text: "T", position });
    const { layout, warnings } = layoutOf({
      widgets: [at("null", null), at("none", undefined), at("half", { x: 0.5, y: 0, w: 1, h: 1 }), at("text", { x: "0", y: 0, w: 1, h: 1 }), at("ok", position)],
      groups: [{ id: "g", position: null }, { id: "ok", position }],
    });
    expect(layout.pages[0].widgets.map((w) => w.id)).toEqual(["ok"]);
    expect(layout.pages[0].groups.map((g) => g.id)).toEqual(["ok"]);
    expect(warnings).toHaveLength(5);
  });

  it("limits the grid like the editor does", () => {
    expect(layoutOf({}, { grid: { columns: 100_000, rows: 48, gap: 8 } }).layout.grid).toEqual({ columns: 48, rows: 48, gap: 8 });
  });
});

describe("ids", () => {
  it("are unique for widgets and groups in the whole layout, and for pages", () => {
    const label = (x: number) => ({ id: "w", kind: "label", text: "T", position: { ...position, x } });
    const { layout, warnings } = normalizeLayout({
      id: "l", version: 2, name: "L", grid: { columns: 4, rows: 4, gap: 8 },
      pages: [
        { id: "p", name: "A", widgets: [label(0), label(1)], groups: [{ id: "g", position }] },
        { id: "p", name: "B", widgets: [label(0)], groups: [{ id: "g", position }] },
        { id: 5, name: { a: 1 } },
      ],
    });
    expect(layout.pages.map((p) => p.id)).toEqual(["p", "p-2", "page-3"]);
    expect(layout.pages[2].name).toBe("Page 3");
    expect(layout.pages.flatMap((p) => p.widgets.map((w) => w.id))).toEqual(["w", "w-2", "w-3"]);
    expect(layout.pages.flatMap((p) => p.groups.map((g) => g.id))).toEqual(["g", "g-2"]);
    expect(warnings).toHaveLength(4);
  });
});

describe("the rest of a layout", () => {
  it("checks page and group conditions, group looks and the target", () => {
    const { layout, warnings } = layoutOf(
      { showWhen: { op: "==" }, groups: [{ id: "g", position, frame: "wavy", title: { a: 1 }, style: "red", disabledWhen: { any: {} } }] },
      { target: { width: "wide", height: 100 } },
    );
    expect(layout.pages[0]).not.toHaveProperty("showWhen");
    expect(layout.pages[0].groups).toEqual([{ id: "g", position, frame: "line" }]);
    expect(layout.target).toBeUndefined();
    expect(warnings.length).toBeGreaterThanOrEqual(3);
  });

  it("works out a target's orientation when it has none", () => {
    expect(layoutOf({}, { target: { width: 1000, height: 600 } }).layout.target).toEqual({ width: 1000, height: 600, orientation: "landscape" });
  });

  it.each([null, 5, "text", [], { pages: [null, 3] }])("makes something of %j", (raw) => {
    expect(normalizeLayout(raw).layout.pages.length).toBeGreaterThan(0);
  });
});
