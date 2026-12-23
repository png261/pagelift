export interface HistoryEntry {
  title: string;
  url: string;
  site: string;
  markdown: string;
  words: number;
  /** Milliseconds since the epoch. */
  savedAt: number;
}

export const HISTORY_LIMIT = 20;
/** Keeps the history well inside the storage.local quota. */
export const HISTORY_MAX_CHARACTERS = 2_000_000;
const KEY = 'history';

/** Newest first. A new clip of the same page replaces the older one. Pure. */
export function addEntry(list: HistoryEntry[], entry: HistoryEntry, limit = HISTORY_LIMIT): HistoryEntry[] {
  const next = [entry, ...list.filter((e) => e.url !== entry.url)].slice(0, limit);
  let total = 0;
  const kept: HistoryEntry[] = [];
  for (const item of next) {
    total += item.markdown.length;
    if (kept.length > 0 && total > HISTORY_MAX_CHARACTERS) break;
    kept.push(item);
  }
  return kept;
}

export async function loadHistory(): Promise<HistoryEntry[]> {
  try {
    const stored = await browser.storage.local.get(KEY);
    const list = stored[KEY];
    return Array.isArray(list) ? (list as HistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export async function saveToHistory(entry: HistoryEntry): Promise<HistoryEntry[]> {
  const list = addEntry(await loadHistory(), entry);
  try {
    await browser.storage.local.set({ [KEY]: list });
  } catch {
    // Storage is full or unavailable: the clip itself still worked.
  }
  return list;
}

export async function clearHistory(): Promise<void> {
  await browser.storage.local.remove(KEY);
}
