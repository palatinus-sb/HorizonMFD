import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteImage, fetchLayout, putLayout, RequestError, requestJson, saveNewLayout, send, settle, uploadImage } from "./api";
import { newLayoutFor } from "./layout/fit";

const fetchMock = vi.fn<(path: string, init: RequestInit) => Promise<Response>>();
const answer = (body: unknown, status = 200, headers = {}) => fetchMock.mockImplementation(() => Promise.resolve(Response.json(body, { status, headers })));
const sent = () => fetchMock.mock.lastCall!;
const layout = newLayoutFor("a", "A", { width: 800, height: 600, orientation: "landscape" });

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("requestJson", () => {
  it("returns the answer, and marks only the requests that change something", async () => {
    answer({ a: 1 });
    expect(await requestJson("/x")).toEqual({ a: 1 });
    expect(sent()[1].headers).toEqual({});
    await requestJson("/x", { method: "PUT", json: { b: 2 } });
    expect(sent()[1]).toMatchObject({ method: "PUT", body: '{"b":2}', headers: { "X-HorizonMFD": "1", "Content-Type": "application/json" } });
  });

  it("throws the server's reason, with its status and answer", async () => {
    answer({ error: "Not valid", errors: { port: "Taken" } }, 400);
    const error = await requestJson("/x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RequestError);
    expect(error).toMatchObject({ message: "Not valid", status: 400, body: { errors: { port: "Taken" } } });
  });

  it("names the status when the server gives no reason", async () => {
    fetchMock.mockResolvedValue(new Response("<html>", { status: 502 }));
    expect(await settle(() => requestJson("/x"))).toEqual({ ok: false, error: "HTTP 502", status: 502, body: {} });
    answer("text", 500);
    expect(await settle(() => requestJson("/x"))).toMatchObject({ error: "HTTP 500", body: {} });
  });

  it("has status 0 when the PC can't be reached", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await settle(() => requestJson("/x"))).toMatchObject({ ok: false, error: "Failed to fetch", status: 0 });
  });
});

it("send doesn't need an answer to read", async () => {
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  await expect(send("/x", { method: "DELETE" })).resolves.toBeUndefined();
});

describe("layouts", () => {
  it("are saved over the version they were loaded with, or only as new", async () => {
    answer({}, 200, { ETag: '"2"' });
    expect(await putLayout(layout, '"1"')).toEqual({ ok: true, etag: '"2"' });
    expect(sent()[1].headers).toMatchObject({ "If-Match": '"1"' });
    await putLayout(layout, "new");
    expect(sent()[1].headers).toMatchObject({ "If-None-Match": "*" });
    await putLayout(layout, null);
    expect(Object.keys(sent()[1].headers!).filter((h) => h.startsWith("If-"))).toEqual([]);
  });

  it("report a conflict, a device that may not save, and other errors", async () => {
    answer({ error: "Changed elsewhere", etag: '"3"' }, 412);
    expect(await putLayout(layout, '"1"')).toEqual({ ok: false, conflict: true, etag: '"3"', error: "Changed elsewhere" });
    answer({ error: "Deleted", etag: null }, 412);
    expect(await putLayout(layout, '"1"')).toMatchObject({ conflict: true, etag: null });
    answer({ error: "Local only" }, 403);
    expect(await putLayout(layout, null)).toMatchObject({ conflict: false, status: 403, error: "Layouts can only be saved on the PC that runs HorizonMFD." });
    answer({ error: "Disk full" }, 500);
    expect(await putLayout(layout, null)).toEqual({ ok: false, conflict: false, status: 500, error: "Disk full" });
  });

  it("get a free id from their name when new", async () => {
    answer({});
    expect(await saveNewLayout({ ...layout, name: "My Pad" }, ["my-pad"])).toBe("my-pad-2");
    expect(sent()[0]).toBe("/layouts/my-pad-2");
    answer({ error: "Taken" }, 412);
    await expect(saveNewLayout(layout, [])).rejects.toThrow("Taken");
  });

  it("are fetched only when they changed", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 304 }));
    expect(await fetchLayout("a", '"1"')).toEqual({ kind: "same" });
    expect(sent()[1].headers).toEqual({ "If-None-Match": '"1"' });
    answer({ error: "Unknown" }, 404);
    expect(await fetchLayout("a", null)).toEqual({ kind: "missing" });
    answer({ id: "a" }, 200, { ETag: '"2"' });
    expect(await fetchLayout("a", null)).toEqual({ kind: "layout", raw: { id: "a" }, etag: '"2"' });
  });
});

it("images say why another device can't change them", async () => {
  answer({ error: "Local only" }, 403);
  expect(await uploadImage(new File(["x"], "a.png", { type: "image/png" }))).toMatchObject({ ok: false, error: "Images can only be added on the gaming PC." });
  expect(await deleteImage("a.png")).toBe("Images can only be removed on the gaming PC.");
});
