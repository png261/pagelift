import { describe, expect, test } from 'bun:test';
import { HISTORY_LIMIT, HISTORY_MAX_CHARACTERS, addEntry, type HistoryEntry } from './history';

const entry = (n: number, markdown = 'text'): HistoryEntry => ({
  title: `Page ${n}`,
  url: `https://example.com/${n}`,
  site: 'example.com',
  markdown,
  words: 1,
  savedAt: n,
});

describe('addEntry', () => {
  test('puts the newest first and does not change the input', () => {
    const list = [entry(1)];
    const next = addEntry(list, entry(2));
    expect(next.map((e) => e.savedAt)).toEqual([2, 1]);
    expect(list).toHaveLength(1);
  });
  test('keeps at most 20 entries', () => {
    let list: HistoryEntry[] = [];
    for (let i = 1; i <= 25; i++) list = addEntry(list, entry(i));
    expect(HISTORY_LIMIT).toBe(20);
    expect(list).toHaveLength(20);
    expect(list[0]!.savedAt).toBe(25);
    expect(list[19]!.savedAt).toBe(6);
  });
  test('a new clip of the same page replaces the old one', () => {
    const next = addEntry([entry(1), entry(2)], { ...entry(2), markdown: 'newer', savedAt: 9 });
    expect(next).toHaveLength(2);
    expect(next[0]!.markdown).toBe('newer');
    expect(next[1]!.url).toBe('https://example.com/1');
  });
  test('drops the oldest entries when the total size is too large, but always keeps the newest', () => {
    const big = 'x'.repeat(HISTORY_MAX_CHARACTERS * 0.6);
    const next = addEntry([entry(1, big), entry(2, big)], entry(3, big));
    expect(next.map((e) => e.savedAt)).toEqual([3]);
    expect(addEntry([], entry(4, 'x'.repeat(HISTORY_MAX_CHARACTERS + 1)))).toHaveLength(1);
  });
});
