import type { IconRef } from "./types";

// Widget icons: a built-in glyph (widgets/glyphs.tsx) or an image uploaded to the PC
// (GET /images/{name}). Hand-written layouts may hold anything here, so the readers check the shape.

/** Where an uploaded image is served. */
export function imageUrl(name: string): string {
  return `/images/${encodeURIComponent(name)}`;
}

/** The uploaded image's name, or undefined when the icon is missing, a glyph, or malformed. */
export function iconImage(icon: IconRef | undefined | null): string | undefined {
  if (icon && typeof icon === "object" && "image" in icon && typeof icon.image === "string" && icon.image !== "") return icon.image;
  return undefined;
}

/** The uploaded images a widget with one icon shows. */
export function iconImages(widget: { icon?: IconRef }): string[] {
  const image = iconImage(widget.icon);
  return image ? [image] : [];
}

/** The built-in glyph's name, or undefined when the icon is missing, an image, or malformed. Unknown names are the drawing's to skip. */
export function iconGlyph(icon: IconRef | undefined | null): string | undefined {
  const glyph: unknown = icon && typeof icon === "object" && "glyph" in icon ? icon.glyph : undefined;
  if (typeof glyph === "string" && glyph !== "") return glyph;
  return undefined;
}
