import type { IconRef, Layout, StateLook, Widget } from "./types";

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

function looksOf(widget: Widget): (StateLook | undefined)[] {
  const s = widget.states;
  return s ? [s.idle, s.active, s.processing, s.disabled] : [];
}

/** True when a widget or one of its states shows the image. */
export function layoutUsesImage(layout: Layout, name: string): boolean {
  return layout.pages.some((page) =>
    page.widgets.some((w) => iconImage(w.icon) === name || looksOf(w).some((look) => iconImage(look?.icon) === name)),
  );
}
