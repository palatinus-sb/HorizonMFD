import { describe, expect, it } from "vitest";
import { normalizeLayout } from "./normalize";
import { matchingPages, pageToSwitchTo } from "./pageSwitch";
import { ctxWith } from "./testing";
import type { Condition, Page } from "./types";

const gearDown: Condition = { ref: { section: "vehicle", path: "gear" }, op: "==", value: "down" };
const landed: Condition = { ref: { section: "vehicle", path: "landed" }, op: "truthy" };

function page(id: string, showWhen?: Condition): Page {
  return { id, name: id, groups: [], widgets: [], ...(showWhen ? { showWhen } : {}) };
}

const pages = [page("main"), page("landing", gearDown), page("ground", landed)];

describe("matchingPages", () => {
  it("lists the pages whose condition matches now", () => {
    expect(matchingPages(pages, ctxWith({ vehicle: { gear: "down", landed: false } }))).toEqual(new Set(["landing"]));
    expect(matchingPages(pages, ctxWith({ vehicle: { gear: "up", landed: true } }))).toEqual(new Set(["ground"]));
  });

  it("matches nothing without data", () => {
    expect(matchingPages(pages, ctxWith({}))).toEqual(new Set());
  });
});

describe("pageToSwitchTo", () => {
  const none = new Set<string>();
  const landing = new Set(["landing"]);

  it("switches when a condition turns true", () => {
    expect(pageToSwitchTo(pages, none, landing)).toBe("landing");
  });

  it("doesn't switch again while it stays true", () => {
    expect(pageToSwitchTo(pages, landing, landing)).toBeUndefined();
  });

  it("switches again after it was false", () => {
    expect(pageToSwitchTo(pages, none, landing)).toBe("landing");
  });

  it("takes the first page when several turn true together", () => {
    expect(pageToSwitchTo(pages, none, new Set(["ground", "landing"]))).toBe("landing");
  });

  it("goes by the newly true one when another stays true", () => {
    expect(pageToSwitchTo(pages, landing, new Set(["ground", "landing"]))).toBe("ground");
  });

  it("counts every match as new on the first evaluation", () => {
    expect(pageToSwitchTo(pages, null, new Set(["ground"]))).toBe("ground");
    expect(pageToSwitchTo(pages, null, none)).toBeUndefined();
  });
});

describe("normalizeLayout keeps showWhen", () => {
  const raw = (showWhen: unknown) => ({ id: "l", version: 2, name: "L", grid: { columns: 4, rows: 3, gap: 8 }, pages: [{ id: "p", name: "P", groups: [], widgets: [], showWhen }] });

  it("keeps a page's condition", () => {
    expect(normalizeLayout(raw(gearDown)).layout.pages[0].showWhen).toEqual(gearDown);
  });

  it("drops a condition that isn't an object", () => {
    expect("showWhen" in normalizeLayout(raw("yes")).layout.pages[0]).toBe(false);
    expect("showWhen" in normalizeLayout(raw(null)).layout.pages[0]).toBe(false);
  });
});
