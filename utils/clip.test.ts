import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { DOMParser } from 'linkedom';
import { clip, extractArticle, snapshotFromHtml, tidyTitle } from './clip';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html') as unknown as Document;
const fixture = readFileSync(new URL('../e2e/fixtures/article.html', import.meta.url), 'utf8');
const URL_ = 'https://harbour.example/notes/tides.html?utm_source=feed&ref=1';
const snapshot = snapshotFromHtml(fixture, URL_, parse);

describe('snapshotFromHtml', () => {
  test('reads the title and the site name', () => {
    expect(snapshot.title).toBe('How Tides Work | Harbour Notes');
    expect(snapshot.siteName).toBe('Harbour Notes');
    expect(snapshot.baseUrl).toBe(URL_);
    expect(snapshot.selectionHtml).toBe('');
  });
  test('honours a base element', () => {
    const s = snapshotFromHtml('<html><head><base href="https://cdn.example/x/"><title>T</title></head><body></body></html>', 'https://a.example/', parse);
    expect(s.baseUrl).toBe('https://cdn.example/x/');
  });
});

describe('clip: article', () => {
  const out = clip(snapshot, { mode: 'article', includeImages: true, parse });

  test('finds the article and leaves the page furniture out', () => {
    expect(out.fellBack).toBe(false);
    expect(out.body).toContain('The sea rises and falls twice a day');
    expect(out.body).toContain('## Spring and neap tides');
    for (const unwanted of ['NAV-SHOULD-NOT-APPEAR', 'AD-SHOULD-NOT-APPEAR', 'SCRIPT-SHOULD-NOT-APPEAR', 'a fixture page for tests']) {
      expect(out.body).not.toContain(unwanted);
    }
  });
  test('page details', () => {
    expect(out.title).toBe('How Tides Work');
    expect(out.site).toBe('Harbour Notes');
    expect(out.url).toBe('https://harbour.example/notes/tides.html?ref=1');
  });
  test('links are absolute and free of tracking', () => {
    expect(out.body).toContain('[tide tables guide](https://harbour.example/guides/tide-tables?page=2)');
    expect(out.body).toContain('[orbit of the Moon](https://example.org/moon)');
    expect(out.body).not.toContain('utm_');
  });
  test('lists, code, table, quote and image survive', () => {
    expect(out.body).toContain('- Spring tides\n  - New moon\n  - Full moon\n- Neap tides');
    expect(out.body).toContain('```python\ndef tidal_range(heights):\n    return max(heights) - min(heights)\n```');
    expect(out.body).toMatch(/\| Phase\s*\| Range\s*\|/);
    expect(out.body).toContain('> Time and tide wait for no one.');
    expect(out.body).toContain('![Tide chart for one week](https://harbour.example/notes/images/tide-chart.png)');
  });
  test('images can be left out', () => {
    const plain = clip(snapshot, { mode: 'article', includeImages: false, parse });
    expect(plain.body).not.toContain('![');
    expect(plain.body).toContain('One week of high and low water.');
  });
});

describe('clip: full page', () => {
  const out = clip(snapshot, { mode: 'full', includeImages: true, parse });
  test('takes the whole body but still drops navigation, adverts and scripts', () => {
    expect(out.body).toContain('# How Tides Work');
    expect(out.body).toContain('a fixture page for tests');
    for (const unwanted of ['NAV-SHOULD-NOT-APPEAR', 'AD-SHOULD-NOT-APPEAR', 'SCRIPT-SHOULD-NOT-APPEAR']) {
      expect(out.body).not.toContain(unwanted);
    }
    expect(out.title).toBe('How Tides Work');
  });
});

describe('tidyTitle', () => {
  test('drops a trailing site name after a separator', () => {
    expect(tidyTitle('How Tides Work | Harbour Notes', 'Harbour Notes')).toBe('How Tides Work');
    expect(tidyTitle('A - B - harbour notes', 'Harbour Notes')).toBe('A - B');
    expect(tidyTitle('Guide — Docs', 'Docs')).toBe('Guide');
  });
  test('keeps titles that only look similar', () => {
    expect(tidyTitle('Cats | Dogs', 'Harbour Notes')).toBe('Cats | Dogs');
    expect(tidyTitle('Harbour Notes', 'Harbour Notes')).toBe('Harbour Notes');
    expect(tidyTitle('Well-known  facts', 'facts')).toBe('Well-known facts');
    expect(tidyTitle('  Spaced \n out ', '')).toBe('Spaced out');
  });
});

describe('clip: selection', () => {
  test('converts only the selected HTML', () => {
    const selected = snapshotFromHtml(fixture, URL_, parse, '<p>Only <a href="../x">this</a> part</p>');
    const out = clip(selected, { mode: 'selection', includeImages: true, parse });
    expect(out.body).toBe('Only [this](https://harbour.example/x) part');
  });
  test('an empty selection gives an empty body', () => {
    expect(clip(snapshot, { mode: 'selection', includeImages: true, parse }).body).toBe('');
  });
});

describe('clip: fallbacks', () => {
  test('falls back to the body when there is no article', () => {
    const s = snapshotFromHtml('<html><head><title>Tiny</title></head><body><p>Hi</p></body></html>', 'https://t.example/', parse);
    const out = clip(s, { mode: 'article', includeImages: true, parse });
    expect(out.body).toBe('Hi');
  });
  test('an empty page gives an empty body and still has a title', () => {
    const s = snapshotFromHtml('<html><head></head><body><canvas></canvas></body></html>', 'https://www.t.example/x', parse);
    const out = clip(s, { mode: 'article', includeImages: true, parse });
    expect(out.body).toBe('');
    expect(out.fellBack).toBe(true);
    expect(out.title).toBe('t.example');
    expect(out.site).toBe('t.example');
  });
  test('extractArticle returns null for an empty document', () => {
    expect(extractArticle(parse('<html><body></body></html>'))).toBeNull();
  });
});
