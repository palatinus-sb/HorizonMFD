// Searching the editor's lists of actions and ready-made buttons by their labels first.

export interface SearchText {
  /** What the item is called in the list. */
  label: string;
  /** Other text it can be found by, e.g. the game's own name for it. */
  keywords?: string;
  /** The heading it is listed under. */
  group?: string;
}

export interface Found<T> {
  /** Each word is in the label; those where the words start a word of it come first. */
  byLabel: T[];
  /** Found with the help of the keywords or the group. */
  others: T[];
}

/** Whether a word of the text starts with `part`: "light" does in "Ship lights", not in "Flight". */
function startsWord(text: string, part: string): boolean {
  for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + 1)) {
    if (at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1])) return true;
  }
  return false;
}

/** The items a search finds, in their own order within each rank. An empty search finds all of them. */
export function searchItems<T>(items: readonly T[], search: string, textOf: (item: T) => SearchText): Found<T> {
  const parts = search.toLowerCase().split(/\s+/).filter(Boolean);
  const starts: T[] = [];
  const within: T[] = [];
  const others: T[] = [];
  for (const item of items) {
    const { label, keywords = "", group = "" } = textOf(item);
    const [name, more, heading] = [label.toLowerCase(), keywords.toLowerCase(), group.toLowerCase()];
    if (parts.every((part) => startsWord(name, part))) starts.push(item);
    else if (parts.every((part) => name.includes(part))) within.push(item);
    // A heading finds everything under it, so only by the start of a word.
    else if (parts.every((part) => name.includes(part) || more.includes(part) || startsWord(heading, part))) others.push(item);
  }
  return { byLabel: [...starts, ...within], others };
}
