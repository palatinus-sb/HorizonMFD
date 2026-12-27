import { useState } from "react";

// The debug page's hidden sections (the events panel goes by "events"), kept in the browser between visits.

const KEY = "horizonmfd.debug.hiddenSections";

type Store = Pick<Storage, "getItem" | "setItem">;

/** The saved section names, or none when nothing (or junk) is stored. */
export function readHidden(storage: Store | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((n): n is string => typeof n === "string") : [];
  } catch {
    return [];
  }
}

export function storeHidden(storage: Store | undefined, names: Iterable<string>): void {
  try {
    storage?.setItem(KEY, JSON.stringify([...names]));
  } catch {
    // Private mode or storage full: the choice just isn't remembered.
  }
}

const browserStorage = (): Store | undefined => (typeof localStorage === "undefined" ? undefined : localStorage);

/** Which sections are hidden; every change is saved. */
export function useHiddenSections() {
  const [hidden, setRaw] = useState<ReadonlySet<string>>(() => new Set(readHidden(browserStorage())));

  const update = (next: Set<string>) => {
    setRaw(next);
    storeHidden(browserStorage(), next);
  };

  const setHidden = (name: string, hide: boolean) => {
    if (hidden.has(name) === hide) return;
    const next = new Set(hidden);
    if (hide) next.add(name);
    else next.delete(name);
    update(next);
  };

  const showAll = () => update(new Set());

  return {
    hidden,
    hide: (name: string) => setHidden(name, true),
    show: (name: string) => setHidden(name, false),
    setHidden,
    showAll,
  };
}
