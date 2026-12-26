import { strToU8, unzipSync, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Layout, Widget } from "../layout/types";
import { KINDS, widgetImages } from "../widgets/registry";
import { exportLayout, importLayout, layoutImages, renameImages } from "./layoutFile";

const position = { x: 0, y: 0, w: 1, h: 1 };
const button = (id: string, image?: string, x = 0): Widget => ({ id, kind: "touch-button", label: id, position: { ...position, x }, ...(image ? { icon: { image } } : {}) });
const layout = (...widgets: Widget[]): Layout => ({
  id: "mine", version: 2, name: "Mine", grid: { columns: 4, rows: 1, gap: 8 }, pages: [{ id: "p", name: "P", groups: [], widgets }],
});

/** The PC's side of the layouts and images API, as far as import and export use it. */
let pc: { layouts: Map<string, Layout>; images: Map<string, string> };
let refuseLayout: boolean;

beforeEach(() => {
  pc = { layouts: new Map(), images: new Map() };
  refuseLayout = false;
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    const url = new URL(path, "http://pc");
    const [, kind, name] = url.pathname.split("/").map(decodeURIComponent);
    const method = init.method ?? "GET";
    const answer = (body: unknown, status = 200) => Response.json(body, { status });
    if (kind === "layouts" && method === "PUT") {
      if (refuseLayout) return answer({ error: "The disk is full" }, 500);
      pc.layouts.set(name, JSON.parse(init.body as string) as Layout);
      return answer({});
    }
    if (kind === "layouts") return answer(pc.layouts.get(name));
    if (method === "POST") {
      const text = await (init.body as File).text();
      if (!text.startsWith("img")) return answer({ error: "Not a PNG, JPEG, GIF, WebP or SVG image" }, 400);
      // Like ImageStore.Add: the same image keeps its name, another one gets the next free.
      const [stem, extension] = url.searchParams.get("name")!.split(".");
      let free = `${stem}.${extension}`;
      for (let n = 2; pc.images.has(free) && pc.images.get(free) !== text; n++) free = `${stem}-${n}.${extension}`;
      pc.images.set(free, text);
      return answer({ name: free, url: "", size: 0, updatedAt: "" }, 201);
    }
    if (method === "DELETE") return pc.images.delete(name) ? new Response(null, { status: 204 }) : answer({}, 404);
    if (!name) return answer({ images: [...pc.images.keys()].map((n) => ({ name: n })) });
    return pc.images.has(name) ? new Response(pc.images.get(name)) : answer({ error: "Unknown image" }, 404);
  });
});
afterEach(() => vi.unstubAllGlobals());

const zipOf = (content: Layout, images: Record<string, string>) =>
  new File([zipSync({ "layout.json": strToU8(JSON.stringify(content)), ...Object.fromEntries(Object.entries(images).map(([n, text]) => [`images/${n}`, strToU8(text)])) })], "from-a-friend.zip");
const iconsOf = (id: string) => pc.layouts.get(id)!.pages[0].widgets.flatMap(widgetImages);

describe("exportLayout", () => {
  it("is plain JSON without uploaded images", async () => {
    pc.layouts.set("mine", layout(button("a")));
    const file = await exportLayout("mine");
    expect(file.fileName).toBe("mine.json");
    expect(JSON.parse(await file.blob.text())).toEqual(layout(button("a")));
    expect(file.warnings).toEqual([]);
  });

  it("is a zip with each image once, and says which are missing", async () => {
    pc.layouts.set("mine", layout(button("a", "ship.png"), button("b", "ship.png", 1), button("c", "gone.png", 2)));
    pc.images.set("ship.png", "img ship").set("unused.png", "img unused");
    const file = await exportLayout("mine");
    expect(file.fileName).toBe("mine.zip");
    const entries = unzipSync(new Uint8Array(await file.blob.arrayBuffer()));
    expect(Object.keys(entries)).toEqual(["layout.json", "images/ship.png"]);
    expect(new TextDecoder().decode(entries["images/ship.png"])).toBe("img ship");
    expect(file.warnings).toEqual([`Image "gone.png" is left out: it isn't on the PC.`]);
  });
});

describe("importLayout", () => {
  it("brings back what was exported", async () => {
    pc.layouts.set("mine", layout(button("a", "ship.png")));
    pc.images.set("ship.png", "img ship");
    const { blob, fileName } = await exportLayout("mine");
    pc.images.clear();
    const imported = await importLayout(new File([blob], fileName), ["mine"]);
    expect(imported).toMatchObject({ id: "mine-2", name: "Mine", warnings: [] });
    expect(iconsOf("mine-2")).toEqual(["ship.png"]);
    expect(pc.images).toEqual(new Map([["ship.png", "img ship"]]));
  });

  it("points the icons at the name the PC gave an image", async () => {
    pc.images.set("ship.png", "img another ship").set("star.png", "img star");
    await importLayout(zipOf(layout(button("a", "ship.png"), button("b", "star.png", 1), button("c", undefined, 2)), { "ship.png": "img ship", "star.png": "img star" }), []);
    expect(iconsOf("mine")).toEqual(["ship-2.png", "star.png"]);
    expect(pc.images.get("ship.png")).toBe("img another ship");
    expect(pc.images.get("ship-2.png")).toBe("img ship");
  });

  it("still takes plain JSON, whatever the file is called", async () => {
    const imported = await importLayout(new File([JSON.stringify(layout(button("a", "gone.png")))], "x.zip"), []);
    expect(imported.id).toBe("mine");
    expect(imported.warnings).toEqual([`Image "gone.png" is neither in the file nor on this PC.`]);
  });

  it("only uploads images the layout shows, under names an image can have", async () => {
    const imported = await importLayout(zipOf(layout(button("a", "../ship.png")), { "../ship.png": "img ship", "extra.png": "img extra" }), []);
    expect(pc.images.size).toBe(0);
    expect(imported.warnings).toHaveLength(1);
  });

  it("removes the images it added when a later step fails, and only those", async () => {
    pc.images.set("old.png", "img old");
    const widgets = [button("a", "old.png"), button("b", "ship.png", 1)];
    refuseLayout = true;
    await expect(importLayout(zipOf(layout(...widgets), { "old.png": "img old", "ship.png": "img ship" }), [])).rejects.toThrow("The disk is full");
    expect([...pc.images.keys()]).toEqual(["old.png"]);

    refuseLayout = false;
    const bad = zipOf(layout(...widgets, button("c", "text.png", 2)), { "ship.png": "img ship", "text.png": "not one" });
    await expect(importLayout(bad, [])).rejects.toThrow("text.png: Not a PNG");
    expect([...pc.images.keys()]).toEqual(["old.png"]);
    expect(pc.layouts.size).toBe(0);
  });

  it.each([
    ["not a layout", new File(["[1]"], "a.json"), "isn't a layout"],
    ["not JSON", new File(["hello"], "a.json"), "isn't a layout"],
    ["a zip without a layout", new File([zipSync({ "a.txt": strToU8("a") })], "a.zip"), "no layout.json"],
    ["half a zip", new File([zipSync({ "layout.json": strToU8("{}") }).slice(0, 40)], "a.zip"), "can't be read"],
    ["an image over 1 MB", zipOf(layout(button("a", "big.png")), { "big.png": "img" + "x".repeat(1024 * 1024) }), "images/big.png in the zip is over 1 MB"],
  ])("refuses %s before changing anything", async (_, file, message) => {
    await expect(importLayout(file, [])).rejects.toThrow(message);
    expect(pc.images.size + pc.layouts.size).toBe(0);
  });
});

it("renames the image of every kind that shows one", () => {
  const kinds = Object.entries(KINDS).filter(([, def]) => def.images);
  expect(kinds.length).toBeGreaterThan(0);
  for (const [kind] of kinds) {
    const before = layout({ id: "a", kind, position, icon: { image: "old.png" } } as unknown as Widget);
    expect(layoutImages(before), kind).toEqual(["old.png"]);
    expect(layoutImages(renameImages(before, new Map([["old.png", "new.png"]]))), kind).toEqual(["new.png"]);
  }
});
