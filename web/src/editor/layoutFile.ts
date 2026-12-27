import type { Zippable } from "fflate";
import { deleteImage, fetchImage, listImages, requestJson, saveNewLayout, uploadImage } from "../api";
import { iconImage } from "../layout/icons";
import { normalizeLayout } from "../layout/normalize";
import type { Layout, Widget } from "../layout/types";
import { widgetImages } from "../widgets/registry";
import { layoutGameActions, layoutKeys } from "./actions";

// Exported layouts: `<id>.json`, or `<id>.zip` with the uploaded images its icons use. The zip has
// `layout.json` and `images/<name>`. fflate is only loaded when there is a zip to make or read.

const LAYOUT_ENTRY = "layout.json";
const IMAGE_FOLDER = "images/";
/** The server's limit for a layout and for an image (LayoutStore.MaxBytes, ImageStore.MaxBytes). */
const MAX_ENTRY_BYTES = 1024 * 1024;
/** Names the server gives images (ImageStore.NamePattern). */
const IMAGE_NAME = /^[a-z0-9][a-z0-9-]{0,47}\.(png|jpg|gif|webp|svg)$/;

export interface ExportedLayout {
  fileName: string;
  blob: Blob;
  warnings: string[];
}

export interface ImportedLayout {
  id: string;
  name: string;
  warnings: string[];
  /** The keys its buttons press (layoutKeys). */
  keys: string[];
  /** The game actions they trigger (layoutGameActions). */
  gameActions: string[];
}

/** The uploaded images a layout's widgets show, each once. */
export function layoutImages(layout: Layout): string[] {
  return [...new Set(layout.pages.flatMap((page) => page.widgets.flatMap(widgetImages)))];
}

function renameIcon(widget: Widget, names: ReadonlyMap<string, string>): Widget {
  if (!("icon" in widget)) return widget;
  const { icon } = widget;
  const renamed = names.get(iconImage(icon) ?? "");
  return renamed ? { ...widget, icon: { image: renamed } } : widget;
}

/** The layout with its images' names replaced (old name → new). */
export function renameImages(layout: Layout, names: ReadonlyMap<string, string>): Layout {
  return { ...layout, pages: layout.pages.map((page) => ({ ...page, widgets: page.widgets.map((w) => renameIcon(w, names)) })) };
}

/** The file to download for a layout: as stored, with its images when it has any. */
export async function exportLayout(id: string): Promise<ExportedLayout> {
  const stored = await requestJson<unknown>(`/layouts/${encodeURIComponent(id)}`);
  const text = JSON.stringify(stored, null, 2);
  const warnings: string[] = [];
  const entries: Zippable = {};
  for (const name of layoutImages(normalizeLayout(stored).layout)) {
    const bytes = IMAGE_NAME.test(name) ? await fetchImage(name) : null;
    if (bytes && bytes.length <= MAX_ENTRY_BYTES) entries[IMAGE_FOLDER + name] = bytes;
    else warnings.push(`Image "${name}" is left out: ${bytes ? "it's over 1 MB" : "it isn't on the PC"}.`);
  }
  if (Object.keys(entries).length === 0) {
    return { fileName: `${id}.json`, blob: new Blob([text], { type: "application/json" }), warnings };
  }
  const { strToU8, zipSync } = await import("fflate");
  const zip = zipSync({ [LAYOUT_ENTRY]: strToU8(text), ...entries });
  return { fileName: `${id}.zip`, blob: new Blob([zip], { type: "application/zip" }), warnings };
}

/** What a file to import holds: the text of its layout, and its images by name. */
interface Contents {
  layout: string;
  /** Those of the asked images it has. Throws when one is too large. */
  images: (names: readonly string[]) => Map<string, Uint8Array<ArrayBuffer>>;
}

/** Told apart by what's in it, not by its name. */
async function open(file: File): Promise<Contents> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;
  if (!isZip) return { layout: new TextDecoder().decode(bytes), images: () => new Map() };

  const { unzipSync } = await import("fflate");
  /** Unpacks only the entries asked for, and none that says it's too large. */
  const unpack = (paths: readonly string[]) => {
    const tooLarge: string[] = [];
    let entries;
    try {
      entries = unzipSync(bytes, {
        filter: ({ name, originalSize }) => {
          if (!paths.includes(name)) return false;
          if (originalSize > MAX_ENTRY_BYTES) tooLarge.push(name);
          return originalSize <= MAX_ENTRY_BYTES;
        },
      });
    } catch {
      throw new Error("The zip can't be read.");
    }
    if (tooLarge.length > 0) throw new Error(`${tooLarge.join(", ")} in the zip is over 1 MB.`);
    return entries;
  };
  const layout = unpack([LAYOUT_ENTRY])[LAYOUT_ENTRY];
  if (!layout) throw new Error(`The zip has no ${LAYOUT_ENTRY}.`);
  return {
    layout: new TextDecoder().decode(layout),
    images: (names) => {
      const entries = unpack(names.map((name) => IMAGE_FOLDER + name));
      return new Map(Object.entries(entries).map(([path, content]) => [path.slice(IMAGE_FOLDER.length), content]));
    },
  };
}

function parseLayout(text: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("The file isn't a layout.");
  return parsed;
}

/**
 * Saves the layout in a file as a new one, and its images with it. The PC may give an image another
 * name (its own is taken by another image): the icons follow. Everything is checked before the first
 * upload; when a later step fails, the images added for it are deleted again. Throws with the reason.
 */
export async function importLayout(file: File, taken: readonly string[]): Promise<ImportedLayout> {
  const contents = await open(file);
  const { layout, warnings } = normalizeLayout(parseLayout(contents.layout));
  const name = layout.name.trim() || file.name.replace(/\.(json|zip)$/i, "");

  const used = layoutImages(layout);
  const images = contents.images(used.filter((image) => IMAGE_NAME.test(image)));
  const existing = new Set(used.length > 0 ? (await listImages()).map((image) => image.name) : []);
  for (const image of used) {
    if (!images.has(image) && !existing.has(image)) warnings.push(`Image "${image}" is neither in the file nor on this PC.`);
  }

  const added: string[] = [];
  try {
    const names = new Map<string, string>();
    for (const [image, bytes] of images) {
      const saved = await uploadImage(new File([bytes], image));
      if (!saved.ok) throw new Error(`${image}: ${saved.error}`);
      names.set(image, saved.value.name);
      if (!existing.has(saved.value.name)) added.push(saved.value.name);
    }
    const id = await saveNewLayout({ ...renameImages(layout, names), name }, taken);
    return { id, name, warnings, keys: layoutKeys(layout), gameActions: layoutGameActions(layout) };
  } catch (e) {
    for (const image of added) await deleteImage(image);
    throw e;
  }
}
