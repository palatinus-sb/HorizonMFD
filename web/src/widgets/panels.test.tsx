// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InputDispatcher } from "../hub/InputDispatcher";
import { eventTime } from "../layout/activity";
import { normalizeLayout } from "../layout/normalize";
import { ctxWith, NOW } from "../layout/testing";
import type { Activity, Contract, EdgeLamp, Heading, Injuries, Layout, Loadout, Location, Memo, Shield, Vital, Weapons, Widget } from "../layout/types";
import { themeRef } from "../layout/theme";
import type { ValueContext } from "../layout/values";
import { ViewerGrid } from "../viewer/ViewerGrid";
import { kindOf, KINDS, resolveWidget } from "./registry";

// The heading, location, contract, weapons, loadout, injuries and activity as drawn, and dimming in the viewer.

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
    expect(textOf(location(), ctx)?.replaceAll("\u200e", "")).toBe("Stanton › CrusaderOrisonJURISDICTIONUEEARMISTICE");
    expect(textOf(location({ look: "tree" }), ctx)).toBe("Stanton└ Crusader└ OrisonJURISDICTIONUEEARMISTICE");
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
    for (const look of ["place", "tree"] as const) expect(textOf(location({ ...none, look }), ctx)).toBe("JURISDICTIONUEEARMISTICE");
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
      expect(place.getByText("ARMISTICE").parentElement!.style.justifyContent).toBe(flex[align]);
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
    expect(screen.getByText("ARMISTICE").parentElement!.textContent).toBe("JURISDICTIONUEEARMISTICE");
    cleanup();
    render(view(location({ showJurisdiction: false }), ctx));
    expect(screen.getByText("ARMISTICE").parentElement!.textContent).toBe("ARMISTICE");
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

describe("all contracts held", () => {
  const open = (text: string) => ({ id: text, text, state: "OBJECTIVE_STATE_OPEN" });
  const done = (text: string) => ({ id: text, text, state: "OBJECTIVE_STATE_COMPLETED" });
  const haul = { id: "h", title: "Haul", objectives: [done("Load it"), open("Fly it"), open("Drop it")], objectives_completed: 1 };
  const hunt = { id: "m-k", definition_id: "k", title: "Hunt", objectives: [open("Find it")], objectives_completed: 0 };
  const survey = { id: "s", title: "Survey", objectives: [], objectives_completed: 0 };
  const details = { contract_id: "k", title: "Hunt", giver_name: "Guild", current_objective: { text: "Search the belt" }, objectives_completed: 0, objectives_total: 2 };
  const ctxOf = (contracts: object[], tracked?: object) => ctxWith({ log_contracts: { contracts }, actor: { state: { tracked_contract: { details: tracked } } } });
  const ctx = ctxOf([haul, hunt, survey], details);
  const contract = (extra: Partial<Contract> = {}): Contract => ({ id: "c", kind: "contract", position, label: "Contracts", show: "both", ...extra });
  const live = (widget: Contract, context: ValueContext) => {
    const { Renderer } = kindOf(widget);
    return <Renderer widget={widget} resolved={resolveWidget(widget, context)} pressed={false} live />;
  };
  const openList = () => fireEvent.click(screen.getByRole("button", { name: "Show all contracts" }));

  it("changes nothing for a widget that doesn't ask for them", () => {
    expect(textOf(contract({ show: undefined }), ctx)).toBe("CONTRACTSHuntGuildSearch the belt0/2");
    expect(textOf(contract({ show: undefined }), ctxOf([haul]))).toBe("NO CONTRACT TRACKED");
  });

  it("lists them by title and progress, the tracked one first and marked", () => {
    expect(textOf(contract({ show: "list" }), ctx)).toBe("CONTRACTS3Hunt0/2Haul1/3Survey");
    expect(textOf(contract({ show: "list", look: "compact", showProgress: false }), ctx)).toBe("HuntHaulSurvey");
    render(view(contract({ show: "list" }), ctx));
    expect(screen.getByRole("img", { name: "Tracked" }).parentElement!.textContent).toBe("Hunt0/2");
    cleanup();
    expect(textOf(contract({ show: "list" }), ctxOf([]))).toBe("NO CONTRACTS");
  });

  it("opens the list on a tap, shows the one picked there, and goes back to the tracked one", () => {
    const { container } = render(live(contract(), ctx));
    expect(container.textContent).toBe("CONTRACTSHuntAll (3) ›GuildSearch the belt0/2");
    openList();
    expect(container.textContent).toBe("CONTRACTS3Hunt0/2›Haul1/3›Survey›");
    fireEvent.click(screen.getByRole("button", { name: /Haul/ }));
    expect(container.textContent).toBe("NOT TRACKED‹ TrackedHaulAll (3) ›Fly itDrop it1/3");
    fireEvent.click(screen.getByRole("button", { name: "‹ Tracked" }));
    expect(container.textContent).toContain("Search the belt");
    openList();
    fireEvent.click(screen.getByRole("button", { name: /Hunt/ }));
    expect(container.textContent).toContain("Search the belt");
  });

  it("does the same in two lines", () => {
    const { container } = render(live(contract({ look: "compact" }), ctx));
    expect(container.textContent).toBe("Hunt0/2Search the beltAll (3) ›");
    openList();
    fireEvent.click(screen.getByRole("button", { name: /Haul/ }));
    expect(container.textContent).toBe("Haul1/3Fly it‹ Tracked");
  });

  it("goes back to the tracked one when the one picked ends", () => {
    const { container, rerender } = render(live(contract(), ctx));
    openList();
    fireEvent.click(screen.getByRole("button", { name: /Haul/ }));
    rerender(live(contract(), ctxOf([hunt, survey], details)));
    expect(container.textContent).toBe("CONTRACTSHuntAll (2) ›GuildSearch the belt0/2");
  });

  it("starts on the list while none is tracked", () => {
    const { container } = render(live(contract(), ctxOf([haul, survey])));
    expect(container.textContent).toBe("CONTRACTS2Haul1/3›Survey›");
    fireEvent.click(screen.getByRole("button", { name: /Haul/ }));
    expect(container.textContent).toBe("NOT TRACKEDHaulAll (2) ›Fly itDrop it1/3");
    openList();
    expect(container.textContent).toBe("CONTRACTS2Haul1/3›Survey›");
  });

  it("doesn't take a swipe over it for a tap", () => {
    const { container } = render(live(contract(), ctx));
    const card = screen.getByRole("button", { name: "Show all contracts" });
    fireEvent.pointerDown(card, { clientX: 200, clientY: 10 });
    fireEvent.click(card, { clientX: 90, clientY: 12, detail: 1 });
    expect(container.textContent).toContain("Search the belt");
    fireEvent.pointerDown(card, { clientX: 200, clientY: 10 });
    fireEvent.click(card, { clientX: 203, clientY: 12, detail: 1 });
    expect(container.textContent).not.toContain("Search the belt");
  });

  it("takes no taps in the editor or while dimmed", () => {
    for (const context of [ctx, ctxOf([haul])]) {
      render(view(contract(), context));
      expect(screen.queryByRole("button")).toBeNull();
      cleanup();
    }
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    const grid = (widget: Contract) => {
      const page = { id: "p", name: "P", groups: [], widgets: [widget] };
      const layout: Layout = { id: "l", version: 2, name: "L", grid: { columns: 3, rows: 2, gap: 8 }, pages: [page] };
      return render(<ViewerGrid layout={layout} page={page} ctx={ctx} pending={{}} dispatcher={{} as InputDispatcher} onPress={() => {}} onSwipe={() => {}} />);
    };
    grid(contract());
    expect(screen.getByRole("button", { name: "Show all contracts" })).toBeTruthy();
    cleanup();
    grid(contract({ dimmedWhen: { ref: { section: "log_contracts", path: "contracts.length" }, op: ">", value: 0 } }));
    expect(screen.getByText("Hunt")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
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

describe("the loadout", () => {
  const item = (name: string, extra: object = {}) => ({ class: "c", name, ...extra });
  const gear = {
    helmet: item("Cap", { weight: "ARMOR_WEIGHT_LIGHT", stowed: true }),
    torso: item("Plate", { weight: "ARMOR_WEIGHT_HEAVY" }),
    arms: item("Sleeves", { weight: "ARMOR_WEIGHT_MEDIUM" }),
    undersuit: item("Suit"),
    weapons: [item("Rifle", { in_hand: true, parts: [item("Magazine"), item("Scope")] }), item("Pistol", { parts: [] })],
    utilities: [],
    supplies: [item("MedPen", { count: 2 })],
  };
  const ctx = ctxWith({ log_loadout: gear });
  const loadout = (extra: Partial<Loadout> = {}): Loadout => ({ id: "o", kind: "loadout", position, label: "Loadout", ...extra });
  const only = { showWeapons: false, showSupplies: false } as const;
  const labels = (container: HTMLElement) => Object.fromEntries([...container.querySelectorAll("[data-label-of]")].map((l) => [l.getAttribute("data-label-of"), l.textContent]));

  it("has the armor as a figure and by name, the weapons with their parts, and the supplies", () => {
    expect(textOf(loadout(), ctx)).toBe("LOADOUTHelmet, not wornCapLTorsoPlateHArmsSleevesMLegs—Backpack—UndersuitSuitRifleIN HANDMagazine · ScopePistol2 MedPen");
    render(view(loadout(), ctx));
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("Armor: helmet light (not worn), torso heavy, arms medium, undersuit");
  });

  it("shows only the blocks it's told to", () => {
    expect(textOf(loadout({ showArmor: false, showSupplies: false }), ctx)).toBe("LOADOUTRifleIN HANDMagazine · ScopePistol");
    expect(textOf(loadout({ showArmor: false, showWeapons: false }), ctx)).toBe("LOADOUT2 MedPen");
  });

  it("has the names alone, or the figure alone with each piece's weight beside it", () => {
    const names = render(view(loadout({ ...only, armor: "names" }), ctx));
    expect(names.queryByRole("img")).toBeNull();
    expect(names.container.textContent).toContain("HelmetCapnot wornL");
    cleanup();
    const { container } = render(view(loadout({ ...only, armor: "figure" }), ctx));
    expect(container.textContent).not.toContain("Plate");
    expect(labels(container)).toEqual({ torso: "H", leftArm: "M" });
  });

  it("puts the weights beside the figure left, right, left, right, from the helmet down", () => {
    const heavy = item("Piece", { weight: "ARMOR_WEIGHT_HEAVY" });
    const { container } = render(view(loadout({ ...only, armor: "figure" }), ctxWith({ log_loadout: { helmet: heavy, torso: heavy, arms: heavy, legs: heavy } })));
    const texts = [...container.querySelectorAll("[data-label-of] text")].sort((a, b) => Number(a.getAttribute("y")) - Number(b.getAttribute("y")));
    expect(texts.map((t) => [t.parentElement!.getAttribute("data-label-of"), Number(t.getAttribute("x")) < 50 ? "left" : "right"])).toEqual([["head", "left"], ["torso", "right"], ["leftArm", "left"], ["rightLeg", "right"]]);
  });

  it("fills the figure where a piece is worn, and dashes a helmet that's off", () => {
    const { container } = render(view(loadout(), ctx));
    const part = (name: string) => container.querySelector(`[data-part-of-body="${name}"]`)!;
    const filled = [...container.querySelectorAll('[data-filled="true"]')].map((p) => p.getAttribute("data-part-of-body"));
    expect(filled).toEqual(["torso", "leftArm", "rightArm"]);
    expect(part("head").querySelector("path")!.getAttribute("stroke-dasharray")).not.toBeNull();
    expect(part("torso").querySelector("path")!.getAttribute("stroke-dasharray")).toBeNull();
  });

  it("joins the body under an undersuit while a piece over it is missing, but for the head", () => {
    const drawn = (armor: object) => {
      const { container, unmount } = render(view(loadout(), ctxWith({ log_loadout: armor })));
      const found = { suit: container.querySelector("[data-suit]") !== null, parts: [...container.querySelectorAll("[data-part-of-body]")].map((p) => p.getAttribute("data-part-of-body")) };
      unmount();
      return found;
    };
    const { torso, arms, undersuit } = gear;
    const body = ["head", "torso", "leftArm", "rightArm", "leftLeg", "rightLeg"];
    expect(drawn({ undersuit })).toEqual({ suit: true, parts: ["head"] });
    expect(drawn({ undersuit, torso, arms })).toEqual({ suit: true, parts: ["head", "torso", "leftArm", "rightArm"] });
    expect(drawn({ undersuit, torso, arms, legs: item("Pants") })).toEqual({ suit: false, parts: body });
    expect(drawn({ torso })).toEqual({ suit: false, parts: body });
  });

  it("has a backpack on the figure only when one is worn", () => {
    const has = (armor: object) => {
      const { container, unmount } = render(view(loadout(), ctxWith({ log_loadout: armor })));
      const found = container.querySelector('[data-part-of-body="backpack"]') !== null;
      unmount();
      return found;
    };
    expect(has(gear)).toBe(false);
    expect(has({ ...gear, backpack: item("Pack") })).toBe(true);
  });

  it("marks injured parts on the figure, only when asked to", () => {
    const hurt = ctxWith({ log_loadout: gear, log_injuries: { injuries: [{ body_part: "BODY_PART_TORSO", severity: "INJURY_SEVERITY_SEVERE", tier: 1 }] } });
    const line = (widget: Loadout) => {
      const { container, unmount } = render(view(widget, hurt));
      const path = container.querySelector('[data-part-of-body="torso"] path')!;
      const found = [path.getAttribute("stroke-width"), container.querySelector("svg")!.getAttribute("aria-label")];
      unmount();
      return found;
    };
    const armor = "Armor: helmet light (not worn), torso heavy, arms medium, undersuit";
    expect(line(loadout())).toEqual(["1.8", armor]);
    expect(line(loadout({ markInjuries: true }))).toEqual(["4", `${armor}. Injuries: torso severe tier 1`]);
  });

  it("says when there is nothing, and previews some in the editor", () => {
    expect(textOf(loadout(), ctxWith({}))).toBe("LOADOUTNO GEAR");
    expect(textOf(loadout({ emptyText: "bare" }), ctx, "idle")).toBe("LOADOUTBARE");
    expect(textOf(loadout(), ctxWith({}), "active")).toContain("IN HAND");
  });
});

describe("the injuries", () => {
  const injury = (part: string, severity: string, tier: number) => ({ body_part: `BODY_PART_${part}`, severity: `INJURY_SEVERITY_${severity}`, tier });
  const ctxOf = (...injuries: object[]) => ctxWith({ log_injuries: { injuries } });
  const ctx = ctxOf(injury("TORSO", "SEVERE", 1), injury("RIGHT_LEG", "SEVERE", 1), injury("LEFT_ARM", "MODERATE", 2), injury("HEAD", "MINOR", 3));
  const injuries = (extra: Partial<Injuries> = {}): Injuries => ({ id: "i", kind: "injuries", position, label: "Injuries", ...extra });
  const NAMES = "TorsoSevere, tier 1Right legSevere, tier 1Left armModerate, tier 2HeadMinor, tier 3";

  it("shows the figure with each part's tier, the names, or both", () => {
    expect(textOf(injuries({ show: "names" }), ctx)).toBe(`INJURIES${NAMES}`);
    expect(textOf(injuries(), ctx)).toBe(`INJURIES3121LR${NAMES}`);
    const { container } = render(view(injuries({ show: "figure" }), ctx));
    expect(container.textContent).toBe("INJURIES3121LR");
    const tiers = [...container.querySelectorAll("[data-label-of]")].map((l) => [l.getAttribute("data-label-of"), l.textContent]);
    expect(tiers).toEqual([["head", "3"], ["torso", "1"], ["leftArm", "2"], ["rightLeg", "1"]]);
  });

  it("colors every part by how bad it is, with an X on a severe head or torso", () => {
    const parts = { HEAD: "head", TORSO: "torso", LEFT_ARM: "leftArm", RIGHT_ARM: "rightArm", LEFT_LEG: "leftLeg", RIGHT_LEG: "rightLeg" };
    const colors = { MINOR: "text", MODERATE: "processing", SEVERE: "rejected" };
    for (const [part, name] of Object.entries(parts)) {
      for (const [severity, color] of Object.entries(colors)) {
        const { container, unmount } = render(view(injuries(), ctxOf(injury(part, severity, 2))));
        const filled = [...container.querySelectorAll<SVGGElement>('[data-filled="true"]')];
        expect(filled.map((g) => g.getAttribute("data-part-of-body"))).toEqual([name]);
        expect(filled[0].querySelector("path")!.getAttribute("style")).toContain(themeRef(color));
        expect(container.querySelector("[data-cross]") !== null).toBe(severity === "SEVERE" && (name === "head" || name === "torso"));
        unmount();
      }
    }
  });

  it("keeps the figure without any, and says so where the names go", () => {
    expect(textOf(injuries(), ctxWith({}))).toBe("INJURIESLRNO INJURIES");
    expect(textOf(injuries({ show: "names", emptyText: "fit" }), ctxOf())).toBe("INJURIESFIT");
    expect(textOf(injuries({ show: "figure" }), ctxOf())).toBe("INJURIESLR");
    expect(textOf(injuries(), ctxOf(), "active")).toContain("Severe, tier 1");
  });
});

describe("the activity", () => {
  const event = (type: string, text: string, minutesAgo: number, tone = "UNSPECIFIED") => ({ at_unix_ms: String(NOW - minutesAgo * 60_000), type: `LOG_EVENT_TYPE_${type}`, text, tone: `LOG_EVENT_TONE_${tone}` });
  const ctx = ctxWith({ log_activity: { events: [event("VEHICLE_DESTROYED", "Lost: Ship", 1, "BAD"), event("ZONE", "Entered zone", 2), event("OBJECTIVE", "New objective", 3), event("CONTRACT", "Contract accepted", 65)] } });
  const activity = (extra: Partial<Activity> = {}): Activity => ({ id: "a", kind: "activity", position, label: "Activity", ...extra });
  const time = (minutesAgo: number) => eventTime(NOW - minutesAgo * 60_000);

  it("has the events with their time, without the frequent types unless asked for", () => {
    expect(textOf(activity(), ctx)).toBe(`ACTIVITY${time(1)}Lost: Ship${time(65)}Contract accepted`);
    expect(textOf(activity({ types: ["zone"] }), ctx)).toBe(`ACTIVITY${time(2)}Entered zone`);
    expect(textOf(activity({ types: "x" as unknown as [] }), ctx)).toContain("Lost: Ship");
  });

  it("is added from a variant, each with its title and events", () => {
    const shown = Object.fromEntries((KINDS.activity.variants ?? []).map((v) => [v.id, textOf(activity(v.create()), ctx)]));
    expect(shown).toEqual({
      highlights: `ACTIVITY${time(1)}Lost: Ship${time(65)}Contract accepted`,
      all: `ACTIVITY${time(1)}Lost: Ship${time(2)}Entered zone${time(3)}New objective${time(65)}Contract accepted`,
      combat: `COMBAT${time(1)}Lost: Ship`,
      contracts: `CONTRACTS${time(65)}Contract accepted`,
      travel: `SHIP MOVEMENT${time(2)}Entered zone`,
    });
  });

  it("marks what isn't good news", () => {
    render(view(activity(), ctx));
    const dot = (text: string) => (screen.getByText(text).previousElementSibling as HTMLElement).getAttribute("style");
    expect(dot("Lost: Ship")).toContain(themeRef("rejected"));
    expect(dot("Contract accepted")).toContain(themeRef("active"));
  });

  it("says when there are none, and previews the types picked", () => {
    expect(textOf(activity(), ctxWith({}))).toBe("ACTIVITYNO ACTIVITY");
    expect(textOf(activity({ types: [] }), ctx)).toBe("ACTIVITYNO ACTIVITY");
    expect(textOf(activity({ types: ["hangar"] }), ctx, "active")).toContain("Hangar request completed");
    expect(textOf(activity({ types: ["hangar"] }), ctx, "active")).not.toContain("Destroyed");
  });
});

describe("the shields", () => {
  const ship = (faces: number[], health: number) => ctxWith({ vehicle: { state: { health, shields: { level: 0.35, faces } } } });
  const shield = (extra: Partial<Shield> = {}): Shield => ({ id: "s", kind: "shield", position, ...KINDS.shield.create(), ...extra });
  const flashing = (container: HTMLElement) => ({
    arcs: container.querySelectorAll("path[data-flash]").length,
    texts: [...container.querySelectorAll('span[data-hit="true"]')].map((e) => e.textContent),
    ship: container.querySelector('[data-glyph][data-hit="true"]') !== null,
  });
  const none = { arcs: 0, texts: [], ship: false };

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("have a number per face, or the overall one for a single face, and the hull's", () => {
    expect(textOf(shield(), ship([1, 0.8, 0.6, 0.4], 0.9))).toBe("90%100806040");
    expect(textOf(shield(), ship([0.35], 0.9))).toBe("90%35%");
    expect(textOf(shield({ showLevel: false }), ship([1, 0.8], 0.9))).toBe("90%");
    expect(textOf(shield({ showHull: false }), ship([1, 0.8], 0.9))).toBe("10080");
  });

  it("flash only the part that is hit, until a second after its last hit", () => {
    const { container, rerender } = render(view(shield(), ship([1, 0.8], 0.9)));
    const now = (faces: number[], health: number) => rerender(view(shield(), ship(faces, health)));
    const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
    expect(flashing(container)).toEqual(none);
    now([1, 0.7], 0.9);
    wait(600);
    expect(flashing(container)).toEqual({ arcs: 1, texts: ["70"], ship: false });
    now([1, 0.6], 0.9);
    wait(600);
    expect(flashing(container)).toEqual({ arcs: 1, texts: ["60"], ship: false });
    now([1, 0.65], 0.8);
    wait(500);
    expect(flashing(container)).toEqual({ arcs: 0, texts: ["80%"], ship: true });
    wait(600);
    expect(flashing(container)).toEqual(none);
  });

  it("don't flash when told not to", () => {
    const { container, rerender } = render(view(shield({ flashHits: false }), ship([1, 0.8], 0.9)));
    rerender(view(shield({ flashHits: false }), ship([0.1, 0.1], 0.1)));
    expect(flashing(container)).toEqual(none);
  });
});

describe("a vital's ring", () => {
  it("empties clockwise from the top as a circle, and fills from the left as a semi-circle", () => {
    const lit = (indicator: Vital["indicator"]) => {
      const vital: Vital = { id: "v", kind: "vital", position, ...KINDS.vital.create(), indicator };
      const { container, unmount } = render(view(vital, ctxWith({ actor: { vitals: { health: { current: 75, max: 100 } } } })));
      const { strokeDasharray, strokeDashoffset } = container.querySelector<SVGPathElement>("path[data-fill]")!.style;
      unmount();
      return [strokeDasharray, strokeDashoffset];
    };
    // The first quarter of the way round is skipped.
    expect(lit("circle")).toEqual(["0.75 2", "-0.25"]);
    expect(lit("arc")).toEqual(["0.75 2", "0"]);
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
