import type { IconRef } from "./types";

// Widget icons: an image uploaded to the PC (GET /images/{name}). Hand-written layouts may hold
// anything here, so the reader checks the shape.

/** Where an uploaded image is served. */
export function imageUrl(name: string): string {
  return `/images/${encodeURIComponent(name)}`;
}

/** The image's name, or undefined when the icon is missing or malformed. */
export function iconImage(icon: IconRef | undefined | null): string | undefined {
  if (icon && typeof icon === "object" && typeof icon.image === "string" && icon.image !== "") return icon.image;
  return undefined;
}
