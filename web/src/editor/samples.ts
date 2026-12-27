import { normalizeLayout } from "../layout/normalize";
import type { Layout } from "../layout/types";

// The sample layouts that come with the app: the files the server copies on first run (LayoutStore.cs),
// so a sample is only ever one file. Loaded when asked for, not with the page.

const FILES = import.meta.glob<unknown>("../../../server/src/HorizonMFD.Core/Layouts/Samples/*.json", { import: "default" });

/** Every bundled sample, by name. Throws when one can't be loaded. */
export async function loadSamples(): Promise<Layout[]> {
  const raw = await Promise.all(Object.values(FILES).map((load) => load()));
  return raw.map((r) => normalizeLayout(r).layout).sort((a, b) => a.name.localeCompare(b.name));
}
