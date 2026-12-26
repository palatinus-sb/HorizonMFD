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

/**
 * The viewer's toolbar (viewer/ViewerPage.tsx), px, border included: always there, in full screen
 * too, and the same on every device, so a layout gets the same space wherever it's shown.
 * Big enough for touch-sized buttons.
 */
export const VIEWER_TOOLBAR_HEIGHT = 56;

/** The space the viewer leaves the grid on a screen: all of it below the toolbar. */
export function gridSpace(screen: Size): Size {
  return { width: screen.width, height: Math.max(1, screen.height - VIEWER_TOOLBAR_HEIGHT) };
}

export function orientationOf(size: Size): Orientation {
  return size.width >= size.height ? "landscape" : "portrait";
}

/** The screen turned to an orientation. */
export function oriented(screen: Size, orientation: Orientation): Size {
  const short = Math.min(screen.width, screen.height);
  const long = Math.max(screen.width, screen.height);
  return orientation === "portrait" ? { width: short, height: long } : { width: long, height: short };
}

/**
 * The grid that fits a screen in the viewer (below its toolbar, gridSpace): as many cells of about
 * `cell` px as fit, never smaller than `minCell` (touch targets), and at least one in each direction.
 */
export function fitGrid(screen: Size, { cell = 88, minCell = 64, gap = 8, padding = GRID_PADDING }: FitOptions = {}): GridSize {
  const size = gridSpace(screen);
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

/**
 * Whether the layout was made for a noticeably different shape of space: `viewport` is the space
 * the grid has, compared with what the target screen leaves it (gridSpace).
 */
export function aspectMismatch(viewport: Size, target: LayoutTarget | undefined): boolean {
  if (!target || viewport.width <= 0 || viewport.height <= 0) return false;
  return Math.abs(aspect(viewport) / aspect(gridSpace(target)) - 1) > ASPECT_TOLERANCE;
}

/** px a screen's sides may differ by and still be the one a layout was made for (rounding, zoom steps). */
const SAME_SCREEN_PX = 8;

/**
 * Whether a layout was made for this screen (`screen`: the device's whole screen, either way round):
 * its target has the same sides, in whichever orientation. Browser bars and full screen don't
 * matter, unlike the space the viewer has (aspectMismatch).
 */
export function madeForScreen(target: Size | null | undefined, screen: Size): boolean {
  if (!target || screen.width <= 0 || screen.height <= 0) return false;
  const near = (a: number, b: number) => Math.abs(a - b) <= SAME_SCREEN_PX;
  const [short, long] = [Math.min(target.width, target.height), Math.max(target.width, target.height)];
  return near(short, Math.min(screen.width, screen.height)) && near(long, Math.max(screen.width, screen.height));
}

/**
 * Whether to note that a layout was made for another device. Not on the device it was made for (by
 * id, as reported to it on pairing), nor on a screen with its sides; otherwise only when the screen's
 * shape differs, turned the layout's way. The whole screen is compared, not the space the browser
 * leaves now, so browser bars (not in full screen) never make it show on the right device.
 */
export function madeForAnother(target: LayoutTarget | null | undefined, screen: Size, deviceId: string | null | undefined): boolean {
  if (!target || screen.width <= 0 || screen.height <= 0) return false;
  if (target.deviceId && deviceId && target.deviceId === deviceId) return false;
  if (madeForScreen(target, screen)) return false;
  const [short, long] = [Math.min(screen.width, screen.height), Math.max(screen.width, screen.height)];
  const turned = target.width >= target.height ? { width: long, height: short } : { width: short, height: long };
  return aspectMismatch(gridSpace(turned), target);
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
 * Where the grid goes in `viewport` (the space under the viewer's toolbar, or the editor's canvas).
 * Without a target, or with nearly the same aspect ratio, it fills the viewport and cells stretch;
 * otherwise it keeps the aspect ratio of the space the target screen leaves it (gridSpace),
 * centered (letterboxed).
 */
export function fitBox(viewport: Size, target: LayoutTarget | undefined): Box {
  if (!target || !aspectMismatch(viewport, target)) return { left: 0, top: 0, width: viewport.width, height: viewport.height };
  const space = gridSpace(target);
  const scale = Math.min(viewport.width / space.width, viewport.height / space.height);
  const width = Math.round(space.width * scale);
  const height = Math.round(space.height * scale);
  return { left: Math.round((viewport.width - width) / 2), top: Math.round((viewport.height - height) / 2), width, height };
}

/** Names that mean a device on older Windows versions, so no file can have them (server: ReservedNames.cs). */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/;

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
  if (!slug) return "layout";
  return RESERVED.test(slug) ? `${slug}-layout` : slug;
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
