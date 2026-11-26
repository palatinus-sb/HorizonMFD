import { LAYOUT_VERSION, type GridSize, type Layout, type LayoutTarget, type Orientation } from "./types";

export interface Size {
  width: number;
  height: number;
}

export interface Box extends Size {
  left: number;
  top: number;
}

export interface FitOptions {
  /** Preferred cell size, px. */
  cell?: number;
  /** Smallest cell still comfortable to touch, px. */
  minCell?: number;
  gap?: number;
  /** Space around the grid, px. */
  padding?: number;
}

/**
 * Aspect ratios this close count as the same screen: cells stretch instead of letterboxing. Wide
 * enough for the screen a layout was made for with browser bars and the toolbar taking some of it
 * (a phone in portrait loses about 20 %), narrow enough that a different device shape letterboxes.
 */
export const ASPECT_TOLERANCE = 0.25;

/** px around the grid's cells, as the viewer and editor draw it (viewer/gridParts.tsx). */
export const GRID_PADDING = 12;

export function orientationOf(size: Size): Orientation {
  return size.width >= size.height ? "landscape" : "portrait";
}

/**
 * The grid that fits a screen: as many cells of about `cell` px as fit, never smaller than
 * `minCell` (touch targets), and at least one in each direction.
 */
export function fitGrid(size: Size, { cell = 88, minCell = 64, gap = 8, padding = GRID_PADDING }: FitOptions = {}): GridSize {
  const count = (length: number) => {
    const usable = Math.max(0, length - 2 * padding);
    const preferred = Math.round((usable + gap) / (cell + gap));
    const most = Math.floor((usable + gap) / (minCell + gap));
    return Math.max(1, Math.min(preferred, most));
  };
  return { columns: count(size.width), rows: count(size.height), gap };
}

function aspect(size: Size): number {
  return size.width / size.height;
}

/** Whether the layout was made for a noticeably different shape of screen. */
export function aspectMismatch(viewport: Size, target: LayoutTarget | undefined): boolean {
  if (!target || viewport.width <= 0 || viewport.height <= 0) return false;
  return Math.abs(aspect(viewport) / aspect(target) - 1) > ASPECT_TOLERANCE;
}

/**
 * Whether the viewer turns the page a quarter turn so the layout shows in its own orientation: on a
 * touch device (one held in the hand, which the user can turn) whose screen is currently the other
 * way round, where the browser couldn't lock the orientation. A PC letterboxes instead.
 */
export function needsRotation(target: LayoutTarget | undefined, available: Size, touch: boolean): boolean {
  if (!target || !touch || available.width <= 0 || available.height <= 0) return false;
  return orientationOf(available) !== target.orientation;
}

/** The page in a rotated viewer is the viewport turned: its width is the viewport's height. */
export function rotatedSize(size: Size): Size {
  return { width: size.height, height: size.width };
}

/**
 * A pointer movement on the screen in the axes of content turned a quarter turn clockwise
 * (`rotate(90deg)`): the content's x runs down the screen, its y runs right to left.
 */
export function rotateDelta(dx: number, dy: number): { dx: number; dy: number } {
  return { dx: dy, dy: -dx };
}

/**
 * Where the grid goes in the viewport. Without a target, or with nearly the same aspect ratio, it
 * fills the viewport and cells stretch; otherwise it keeps the target's aspect ratio, centered
 * (letterboxed).
 */
export function fitBox(viewport: Size, target: LayoutTarget | undefined): Box {
  if (!target || !aspectMismatch(viewport, target)) return { left: 0, top: 0, width: viewport.width, height: viewport.height };
  const scale = Math.min(viewport.width / target.width, viewport.height / target.height);
  const width = Math.round(target.width * scale);
  const height = Math.round(target.height * scale);
  return { left: Math.round((viewport.width - width) / 2), top: Math.round((viewport.height - height) / 2), width, height };
}

/** A URL-safe id from a name: "My iPad layout" → "my-ipad-layout". */
export function slugify(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 56)
    .replace(/-+$/, "");
  return slug || "layout";
}

/** The first of `base`, `base-2`, `base-3`, … that isn't taken. */
export function uniqueId(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const id = `${base}-${n}`;
    if (!used.has(id)) return id;
  }
}

/** An empty one-page layout sized for a screen. */
export function newLayoutFor(id: string, name: string, target: LayoutTarget, grid: GridSize = fitGrid(target)): Layout {
  return {
    id,
    version: LAYOUT_VERSION,
    name,
    grid,
    target,
    pages: [{ id: "page-1", name: "Page 1", groups: [], widgets: [] }],
  };
}
