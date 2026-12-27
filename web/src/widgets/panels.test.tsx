// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InputDispatcher } from "../hub/InputDispatcher";
import { normalizeLayout } from "../layout/normalize";
import { ctxWith, NOW } from "../layout/testing";
import type { Contract, EdgeLamp, Heading, Layout, Location, Memo, Weapons, Widget } from "../layout/types";
import { themeRef } from "../layout/theme";
import type { ValueContext } from "../layout/values";
import { ViewerGrid } from "../viewer/ViewerGrid";
import { kindOf, resolveWidget } from "./registry";

// The heading, location, contract and weapons as drawn, and dimming in the viewer.

const position = { x: 0, y: 0, w: 3, h: 2 };

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const view = (widget: Widget, ctx: ValueContext, forced?: "idle" | "active") => {
  const { Renderer } = kindOf(widget);
  return <Renderer widget={widget} resolved={resolveWidget(widget, ctx, { forced })} pressed={false} />;
};
const textOf = (widget: Widget, ctx: ValueContext, forced?: "idle" | "active") => {
  const { container, unmount } = render(view(widget, ctx, forced));
  const text = container.textContent;
  unmount();
  return text;
};

describe("the heading strip", () => {
  const at = (heading?: number) => ctxWith({ vehicle: { state: { flight: { instruments: { heading } } } } });
  const heading = (extra: Partial<Heading> = {}): Heading => ({ id: "h", kind: "heading", position, ...extra });
  const shift = (container: HTMLElement) => container.querySelector<HTMLElement>('[style*="translateX"]')!.style.transform;

  it("goes on past north instead of all the way back", () => {
    const { container, rerender } = render(view(heading(), at(351)));
    expect(shift(container)).toBe("translateX(-390%)");
    rerender(view(heading(), at(9)));
    expect(shift(container)).toBe("translateX(-410%)");
  });

  it("shows the number above or on the strip, or not at all", () => {
    expect(textOf(heading(), at(270))).toMatch(/^270/);
    const { container } = render(view(heading({ look: "inline" }), at(270)));
    expect(container.querySelector('[data-inline="true"]')?.textContent).toBe("270");
    expect(textOf(heading({ look: "strip" }), at(270))).not.toContain("270");
  });

  it("dims without a value, and takes a hand-written span", () => {
    const { container } = render(view(heading({ span: "x" as unknown as number }), at()));
    expect(container.querySelector('[data-missing="true"]')).not.toBeNull();
    expect(resolveWidget(heading({ span: 5000 }), at(0))).toMatchObject({ span: 360 });
  });
});

describe("the location", () => {
  const ctx = ctxWith({ actor: { state: { location: { hierarchy: ["Stanton", "Crusader", "Orison"].map((display_name) => ({ display_name })), jurisdiction: { display_name: "UEE" }, armistice_zone: true } } } });
  const location = (extra: Partial<Location> = {}): Location => ({ id: "l", kind: "location", position, ...extra });

  it("shows the place under the ones around it, or as a tree", () => {
    expect(textOf(location(), ctx)?.replaceAll("\u200e", "")).toBe("Stanton › CrusaderOrisonJURISDICTIONUEEARMISTICE ZONE");
    expect(textOf(location({ look: "tree" }), ctx)).toBe("Stanton└ Crusader└ OrisonJURISDICTIONUEEARMISTICE ZONE");
  });

  it("shows only the lines it's told to, in both looks", () => {
    const bare = { showJurisdiction: false, showArmistice: false };
    const both = (extra: Partial<Location>) => (["place", "tree"] as const).map((look) => textOf(location({ ...bare, ...extra, look }), ctx)?.replaceAll("\u200e", ""));
    expect(both({ showSystem: false })).toEqual(["CrusaderOrison", "Crusader└ Orison"]);
    expect(both({ showBetween: false })).toEqual(["StantonOrison", "Stanton└ Orison"]);
    // The next one in takes the place's.
    expect(both({ showPlace: false })).toEqual(["StantonCrusader", "Stanton└ Crusader"]);
    expect(both({ showSystem: false, showBetween: false })).toEqual(["Orison", "Orison"]);
  });

  it("has no place line without any, and shows — when the place isn't known", () => {
    const none = { showSystem: false, showBetween: false, showPlace: false };
    for (const look of ["place", "tree"] as const) expect(textOf(location({ ...none, look }), ctx)).toBe("JURISDICTIONUEEARMISTICE ZONE");
    expect(textOf(location(none), ctxWith({}))).toBe("");
    expect(textOf(location(), ctxWith({}))).toBe("—");
    expect(textOf(location({ look: "tree" }), ctxWith({}))).toBe("—");
  });

  it("aligns every line, a tree as a whole", () => {
    const flex = { left: "flex-start", center: "center", right: "flex-end" };
    for (const align of ["left", "center", "right"] as const) {
      const place = render(view(location({ align }), ctx));
      expect(place.getByText("Orison").style.textAlign).toBe(align);
      expect(place.getByText(/Stanton › Crusader/).style.textAlign).toBe(align);
      expect(place.getByText("ARMISTICE ZONE").parentElement!.style.justifyContent).toBe(flex[align]);
      cleanup();
      const tree = render(view(location({ align, look: "tree" }), ctx));
      expect(tree.getByText("Stanton").parentElement!.style.alignSelf).toBe(flex[align]);
      cleanup();
    }
    render(view(location(), ctx));
    expect(screen.getByText("Orison").style.textAlign).toBe("left");
  });

  it("has the armistice badge in the jurisdiction's row, or alone", () => {
    render(view(location(), ctx));
    expect(screen.getByText("ARMISTICE ZONE").parentElement!.textContent).toBe("JURISDICTIONUEEARMISTICE ZONE");
    cleanup();
    render(view(location({ showJurisdiction: false }), ctx));
    expect(screen.getByText("ARMISTICE ZONE").parentElement!.textContent).toBe("ARMISTICE ZONE");
  });
});

describe("the edge lamp", () => {
  it("shows its state on the bar only: the text keeps its colors", () => {
    const colors = (extra: Partial<EdgeLamp>, forced: "idle" | "active") => {
      const lamp: EdgeLamp = { id: "e", kind: "edge-lamp", position, label: "GEAR", sublabel: "DOWN", ...extra };
      const { container, unmount } = render(view(lamp, ctxWith({}), forced));
      const found = [...container.querySelectorAll("span")].map((line) => getComputedStyle(line).color);
      unmount();
      return found;
    };
    const lit = colors({}, "active");
    expect(lit).toHaveLength(2);
    expect(colors({}, "idle")).toEqual(lit);
    expect(colors({ unlit: { color: "#ff0000" } }, "idle")).toEqual(lit);
    expect(colors({ color: "#00ff00" }, "active")).toEqual(lit);
  });
});

describe("default colors", () => {
  it("are active for the contract's progress, and info for the armistice badge and a nominal annunciator", () => {
    const color = (widget: Widget) => resolveWidget(widget, ctxWith({}), {});
    expect(color({ id: "c", kind: "contract", position })).toMatchObject({ color: themeRef("active") });
    expect(color({ id: "l", kind: "location", position })).toMatchObject({ armisticeColor: themeRef("info") });
    const { container } = render(view({ id: "a", kind: "annunciator", position, label: "PWR" }, ctxWith({})));
    expect(container.innerHTML).toContain(`--nominal: ${themeRef("info")}`);
  });
});

describe("the contract", () => {
  const details = { title: "Deliver", giver_name: "Covalex", current_objective: { text: "Collect it" }, objectives_completed: 1, objectives_total: 3, ends_at_unix_ms: String(NOW + 90_000) };
  const ctx = ctxWith({ actor: { state: { tracked_contract: { revision: 2, details } } } });
  const contract = (extra: Partial<Contract> = {}): Contract => ({ id: "c", kind: "contract", position, label: "Contract", ...extra });

  it("is a card, or two lines", () => {
    expect(textOf(contract(), ctx)).toBe("CONTRACT1:30DeliverCovalexCollect it1/3");
    expect(textOf(contract({ look: "compact" }), ctx)).toBe("Deliver1/3Collect it1:30");
    expect(textOf(contract({ showGiver: false, showProgress: false, showTime: false }), ctx)).toBe("CONTRACTDeliverCollect it");
  });

  it("has a segment per objective, or one bar for many", () => {
    render(view(contract(), ctx));
    const bar = screen.getByRole("progressbar");
    expect([bar.children.length, bar.querySelectorAll('[data-done="true"]').length]).toEqual([3, 1]);
    cleanup();
    render(view(contract(), ctxWith({ actor: { state: { tracked_contract: { details: { ...details, objectives_total: 40 } } } } })));
    expect(screen.getByRole("progressbar").children).toHaveLength(1);
  });

  it("says so when none is tracked, and previews one in the editor", () => {
    const none = ctxWith({ actor: { state: { tracked_contract: { revision: 3 } } } });
    expect(textOf(contract(), none)).toBe("NO CONTRACT TRACKED");
    expect(textOf(contract({ emptyText: "free" }), none)).toBe("FREE");
    expect(textOf(contract(), none, "active")).toContain("24:10");
    expect(textOf(contract(), ctx, "idle")).toBe("NO CONTRACT TRACKED");
  });
});

describe("the weapons", () => {
  const gun = (name: string, ready_to_fire: boolean) => ({ name, ready_to_fire, is_powered: true });
  const ctx = ctxWith({ weapons: { weapons: [gun("KLWE_LaserRepeater_S5_200000020734", true), gun("KLWE_LaserRepeater_S5_200000020780", false), gun("BEHR_BallisticGatling_S3_200000020781", true)] } });
  const weapons = (extra: Partial<Weapons> = {}): Weapons => ({ id: "w", kind: "weapons", position, label: "Weapons", ...extra });

  it("has a line per type with a light per gun, or a line per gun", () => {
    expect(textOf(weapons(), ctx)).toBe("WEAPONSLaser Repeater S51/2Ballistic Gatling S31/1");
    expect(textOf(weapons({ separate: true, showMaker: true }), ctx)).toBe("WEAPONSKLWE Laser Repeater S5READYKLWE Laser Repeater S5—BEHR Ballistic Gatling S3READY");
    const { container } = render(view(weapons(), ctx));
    expect([...container.querySelectorAll("[data-readiness]")].map((l) => l.getAttribute("data-readiness"))).toEqual(["ready", "waiting", "ready"]);
  });

  it("only counts many guns, and says when there are none", () => {
    const many = ctxWith({ weapons: { weapons: Array.from({ length: 9 }, (_, i) => gun(`KLWE_LaserRepeater_S1_20000002073${i}`, true)) } });
    const { container } = render(view(weapons(), many));
    expect(container.querySelector("[data-readiness]")).toBeNull();
    expect(container.textContent).toContain("9/9");
    expect(textOf(weapons(), ctxWith({}))).toBe("WEAPONSNO WEAPONS");
  });
});

describe("a memo", () => {
  it("wraps its lines when asked to", () => {
    const memo: Memo = { id: "m", kind: "memo", position, lines: [{ text: "A" }], valign: "top" };
    const screenOf = (widget: Memo) => render(view(widget, ctxWith({}))).container.querySelector("[data-valign]")!;
    expect(screenOf(memo).getAttribute("data-wrap")).toBeNull();
    expect(screenOf({ ...memo, wrap: true }).getAttribute("data-wrap")).toBe("true");
  });
});

describe("a widget dimmed by its own condition", () => {
  const dimmedWhen = { ref: { section: "vehicle", path: "nav" }, op: "truthy" };
  const layoutWith = (when: unknown) =>
    normalizeLayout({ id: "l", name: "L", version: 2, grid: { columns: 2, rows: 1, gap: 0 }, pages: [{ id: "p", name: "P", widgets: [{ id: "b", kind: "touch-button", label: "B", position: { x: 0, y: 0, w: 1, h: 1 }, action: { kind: "tap", keys: { modifiers: [], key: "n" } }, dimmedWhen: when }] }] });
  const press = vi.fn(() => () => undefined);
  const dispatcher = { press } as unknown as InputDispatcher;
  const grid = (layout: Layout, nav: boolean) => (
    <ViewerGrid layout={layout} page={layout.pages[0]} ctx={ctxWith({ vehicle: { nav } })} pending={{}} dispatcher={dispatcher} onPress={() => undefined} onSwipe={() => undefined} />
  );

  it("sends nothing until it's bright again", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(100);
    HTMLElement.prototype.setPointerCapture = () => undefined;
    const { layout, warnings } = layoutWith(dimmedWhen);
    expect(warnings).toEqual([]);
    const { rerender } = render(grid(layout, true));
    const button = screen.getByRole("button");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.pointerDown(button, { pointerId: 1, button: 0 });
    expect(press).not.toHaveBeenCalled();
    rerender(grid(layout, false));
    fireEvent.pointerDown(button, { pointerId: 2, button: 0 });
    expect(press).toHaveBeenCalledTimes(1);
  });

  it("drops a condition that isn't one", () => {
    const { layout, warnings } = layoutWith({ op: "truthy" });
    expect("dimmedWhen" in layout.pages[0].widgets[0]).toBe(false);
    expect(warnings).toEqual([expect.stringContaining("dimmedWhen isn't a condition")]);
  });
});
