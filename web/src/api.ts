import { slugify, uniqueId } from "./layout/fit";
import type { Layout, LayoutSummary } from "./layout/types";

/** Required on every request that changes the PC (the server rejects them without it, see LocalWriteGuard.cs). */
const GUARD_HEADER = { "X-HorizonMFD": "1" } as const;

/** The message of an error thrown by fetch or JSON parsing. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** A request that failed. */
export class RequestError extends Error {
  /** The server's answer, 0 when there was none. */
  readonly status: number;
  /** The JSON it answered with, if any. */
  readonly body: Record<string, unknown>;

  constructor(message: string, status: number, body: Record<string, unknown> = {}) {
    super(message);
    this.name = "RequestError";
    this.status = status;
    this.body = body;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  headers?: Record<string, string>;
  /** Sent as JSON. */
  json?: unknown;
  body?: BodyInit;
}

/** Asks the server, and throws a RequestError with its reason when it refuses or can't be reached. */
async function request(path: string, { method = "GET", headers, json, body }: RequestOptions = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: { ...(method === "GET" ? {} : GUARD_HEADER), ...(json === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
      body: json === undefined ? body : JSON.stringify(json),
      cache: "no-store",
    });
  } catch (e) {
    throw new RequestError(errorMessage(e), 0);
  }
  if (res.ok) return res;
  const answer: unknown = await res.json().catch(() => null);
  const details = answer && typeof answer === "object" ? (answer as Record<string, unknown>) : {};
  throw new RequestError(typeof details.error === "string" ? details.error : `HTTP ${res.status}`, res.status, details);
}

/** Asks the server and returns the JSON it answers with. Throws a RequestError when it fails. */
export async function requestJson<T>(path: string, options?: RequestOptions): Promise<T> {
  return (await (await request(path, options)).json()) as T;
}

/** Asks the server for something with no answer to read. Throws a RequestError when it fails. */
export async function send(path: string, options: RequestOptions): Promise<void> {
  await request(path, options);
}

/** `status`: the server's answer, 0 when there was none; `body`: the JSON it came with (RequestError). */
type Failed = { ok: false; error: string; status: number; body: Record<string, unknown> };

export type Settled<T> = { ok: true; value: T } | Failed;

/**
 * Runs `task` and returns its result or its error message, never throwing. Components and hooks
 * use this instead of try/catch, which the React Compiler mostly can't compile (it then skips the
 * whole component, leaving its callbacks unmemoized).
 */
export async function settle<T>(task: () => Promise<T>): Promise<Settled<T>> {
  try {
    return { ok: true, value: await task() };
  } catch (e) {
    const { status, body } = e instanceof RequestError ? e : { status: 0, body: {} };
    return { ok: false, error: errorMessage(e), status, body };
  }
}

/** The layouts on the PC. */
export async function listLayouts(): Promise<LayoutSummary[]> {
  return (await requestJson<{ layouts: LayoutSummary[] }>("/layouts")).layouts;
}

/** `raw` is as stored: normalizeLayout checks it. */
export type FetchedLayout = { kind: "same" } | { kind: "missing" } | { kind: "layout"; raw: unknown; etag: string | null };

/** A layout, unless it's still the version `etag` names. */
export async function fetchLayout(id: string, etag: string | null): Promise<FetchedLayout> {
  const res = await fetch(`/layouts/${encodeURIComponent(id)}`, { headers: etag ? { "If-None-Match": etag } : {}, cache: "no-cache" });
  if (res.status === 304) return { kind: "same" };
  if (res.status === 404) return { kind: "missing" };
  if (!res.ok) throw new RequestError(`HTTP ${res.status}`, res.status);
  return { kind: "layout", raw: await res.json(), etag: res.headers.get("ETag") };
}

export type PutLayoutResult =
  | { ok: true; etag: string | null }
  /** Saved elsewhere since `base` (or, for a new one, the id is taken). `etag`: the stored version, null if none. */
  | { ok: false; conflict: true; etag: string | null; error: string }
  /** `status` 0: the request didn't reach the PC. 403: not allowed from this device. */
  | { ok: false; conflict: false; status: number; error: string };

/**
 * Saves a layout on the PC (server/src/HorizonMFD.Core/Http/LayoutEndpoints.cs).
 * `base`: the ETag it was loaded with, so a save over someone else's is refused (If-Match);
 * `"new"` for a layout that must not replace one (If-None-Match: *); null to save regardless.
 */
export async function putLayout(layout: Layout, base: string | "new" | null): Promise<PutLayoutResult> {
  const headers: Record<string, string> = {};
  if (base === "new") headers["If-None-Match"] = "*";
  else if (base) headers["If-Match"] = base;
  const sent = await settle(() => request(`/layouts/${encodeURIComponent(layout.id)}`, { method: "PUT", headers, json: layout }));
  if (sent.ok) return { ok: true, etag: sent.value.headers.get("ETag") };
  if (sent.status === 412) return { ok: false, conflict: true, etag: typeof sent.body.etag === "string" ? sent.body.etag : null, error: sent.error };
  const error = sent.status === 403 ? "Layouts can only be saved on the PC that runs HorizonMFD." : sent.error;
  return { ok: false, conflict: false, status: sent.status, error };
}

/** Saves a layout as a new one, under a free id made from its name. Returns the id, or throws with the reason. */
export async function saveNewLayout(layout: Layout, taken: readonly string[]): Promise<string> {
  const id = uniqueId(slugify(layout.name), taken);
  const saved = await putLayout({ ...layout, id }, "new");
  if (!saved.ok) throw new Error(saved.error);
  return id;
}

/** Deletes a layout on the PC. Throws when it can't. */
export function deleteLayout(id: string): Promise<void> {
  return send(`/layouts/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** An image uploaded to the PC for widget icons (server/src/HorizonMFD.Core/Http/ImageEndpoints.cs). */
export interface ImageInfo {
  name: string;
  url: string;
  size: number;
  updatedAt: string;
}

/** The uploaded images. */
export async function listImages(): Promise<ImageInfo[]> {
  return (await requestJson<{ images: ImageInfo[] }>("/images")).images;
}

/** An uploaded image's bytes, or null when the PC doesn't have it. */
export async function fetchImage(name: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const got = await settle(async () => (await request(`/images/${encodeURIComponent(name)}`)).arrayBuffer());
  if (got.ok) return new Uint8Array(got.value);
  if (got.status === 404) return null;
  throw new RequestError(got.error, got.status);
}

/** Uploads an image; the PC picks its name (from the file's). */
export async function uploadImage(file: File): Promise<Settled<ImageInfo>> {
  const headers = { "Content-Type": file.type || "application/octet-stream" };
  const sent = await settle(() => requestJson<ImageInfo>(`/images?name=${encodeURIComponent(file.name)}`, { method: "POST", headers, body: file }));
  return !sent.ok && sent.status === 403 ? { ...sent, error: "Images can only be added on the gaming PC." } : sent;
}

/** Deletes an uploaded image. Null when deleted, else the error. */
export async function deleteImage(name: string): Promise<string | null> {
  const sent = await settle(() => send(`/images/${encodeURIComponent(name)}`, { method: "DELETE" }));
  if (sent.ok) return null;
  return sent.status === 403 ? "Images can only be removed on the gaming PC." : sent.error;
}
