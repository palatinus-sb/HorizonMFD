import type { Layout } from "./layout/types";

/** Required on every request that changes the PC (the server rejects them without it, see LocalWriteGuard.cs). */
export const GUARD_HEADER = { "X-Sc-Data-Tunnel": "1" } as const;

/** The message of an error thrown by fetch or JSON parsing. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export type Settled<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Runs `task` and returns its result or its error message, never throwing. Components and hooks
 * use this instead of try/catch, which the React Compiler mostly can't compile (it then skips the
 * whole component, leaving its callbacks unmemoized).
 */
export async function settle<T>(task: () => Promise<T>): Promise<Settled<T>> {
  try {
    return { ok: true, value: await task() };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

export type PutLayoutResult =
  | { ok: true; etag: string | null }
  /** Saved elsewhere since `base` (or, for a new one, the id is taken). `etag`: the stored version, null if none. */
  | { ok: false; conflict: true; etag: string | null; error: string }
  /** `status` 0: the request didn't reach the PC. 403: not allowed from this device. */
  | { ok: false; conflict: false; status: number; error: string };

/**
 * Saves a layout on the PC (server/src/ScDataTunnel.Core/Http/LayoutEndpoints.cs).
 * `base`: the ETag it was loaded with, so a save over someone else's is refused (If-Match);
 * `"new"` for a layout that must not replace one (If-None-Match: *); null to save regardless.
 */
export async function putLayout(layout: Layout, base: string | "new" | null): Promise<PutLayoutResult> {
  const headers: Record<string, string> = { ...GUARD_HEADER, "Content-Type": "application/json" };
  if (base === "new") headers["If-None-Match"] = "*";
  else if (base) headers["If-Match"] = base;
  let res: Response;
  try {
    res = await fetch(`/layouts/${encodeURIComponent(layout.id)}`, { method: "PUT", headers, body: JSON.stringify(layout) });
  } catch (e) {
    return { ok: false, conflict: false, status: 0, error: errorMessage(e) };
  }
  if (res.ok) return { ok: true, etag: res.headers.get("ETag") };
  const body = (await res.json().catch(() => ({}))) as { error?: string; etag?: string | null };
  const error = body.error ?? `HTTP ${res.status}`;
  if (res.status === 412) return { ok: false, conflict: true, etag: body.etag ?? null, error };
  return { ok: false, conflict: false, status: res.status, error };
}

/** Deletes a layout on the PC. Null when deleted, else the error. */
export async function deleteLayout(id: string): Promise<string | null> {
  try {
    const res = await fetch(`/layouts/${encodeURIComponent(id)}`, { method: "DELETE", headers: GUARD_HEADER });
    if (res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return body.error ?? `HTTP ${res.status}`;
  } catch (e) {
    return errorMessage(e);
  }
}

/** An image uploaded to the PC for widget icons (server/src/ScDataTunnel.Core/Http/ImageEndpoints.cs). */
export interface ImageInfo {
  name: string;
  url: string;
  size: number;
  updatedAt: string;
}

/** The uploaded images. */
export async function listImages(): Promise<ImageInfo[]> {
  const res = await fetch("/images", { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return ((await res.json()) as { images: ImageInfo[] }).images;
}

/** Uploads an image; the PC picks its name (from the file's). Returns it, or the error. */
export async function uploadImage(file: File): Promise<{ ok: true; image: ImageInfo } | { ok: false; error: string }> {
  try {
    const res = await fetch(`/images?name=${encodeURIComponent(file.name)}`, {
      method: "POST",
      headers: { ...GUARD_HEADER, "Content-Type": file.type || "application/octet-stream" },
      body: file,
    });
    const body = (await res.json().catch(() => ({}))) as Partial<ImageInfo> & { error?: string };
    if (res.ok) return { ok: true, image: body as ImageInfo };
    return { ok: false, error: res.status === 403 ? "Images can only be added on the gaming PC." : (body.error ?? `HTTP ${res.status}`) };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

/** Deletes an uploaded image. Null when deleted, else the error. */
export async function deleteImage(name: string): Promise<string | null> {
  try {
    const res = await fetch(`/images/${encodeURIComponent(name)}`, { method: "DELETE", headers: GUARD_HEADER });
    if (res.ok) return null;
    if (res.status === 403) return "Images can only be removed on the gaming PC.";
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return body.error ?? `HTTP ${res.status}`;
  } catch (e) {
    return errorMessage(e);
  }
}
