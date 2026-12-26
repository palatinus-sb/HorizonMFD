/** The page index from the URL hash (`#flight` by id, or `#2` by number), so a reload stays on it. The first page for anything else. */
export function pageIndexFromHash(hash: string, pageIds: string[]): number {
  let key = hash.replace(/^#/, "");
  try {
    key = decodeURIComponent(key);
  } catch {
    // A stray % (typed, or cut off when shared): as it is.
  }
  if (!key) return 0;
  const byId = pageIds.indexOf(key);
  if (byId >= 0) return byId;
  const n = Number(key);
  return Number.isInteger(n) && n >= 1 && n <= pageIds.length ? n - 1 : 0;
}
