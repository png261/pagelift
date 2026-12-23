import { describe, expect, test } from 'bun:test';
import { htmlToMarkdown } from './markdown';
import { renderTable, type Cell } from './tables';

const md = (html: string) => htmlToMarkdown(html, 'https://example.com/a/', { includeImages: true });
const cell = (text: string, header = false, colspan = 1, rowspan = 1): Cell => ({ text, header, colspan, rowspan });

describe('renderTable', () => {
  test('regular grid with a header row becomes a GFM table', () => {
    expect(renderTable([[cell('A', true), cell('B', true)], [cell('1'), cell('2')]], '')).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |');
  });
  test('no header row: an empty header keeps the table valid', () => {
    expect(renderTable([[cell('1'), cell('2')], [cell('3'), cell('4')]], '')).toBe('| | |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |');
  });
  test('a body row that starts with a row header is data, not part of the header', () => {
    const rows = [
      [cell(''), cell('LCP', true), cell('INP', true)],
      [cell('Report', true), cell(''), cell('')],
      [cell('DevTools', true), cell('Yes'), cell('')],
      [cell('Only headers', true), cell('here', true), cell('too', true)],
    ];
    expect(renderTable(rows, '')).toBe(
      '| | LCP | INP |\n| --- | --- | --- |\n| Report | | |\n| DevTools | Yes | |\n| Only headers | here | too |',
    );
  });
  test('rows in thead are all header rows', () => {
    const head = (text: string, colspan = 1): Cell => ({ text, header: true, head: true, colspan, rowspan: 1 });
    const out = renderTable([[head(''), head('A')], [head(''), head('B')], [cell('x', true), cell('1')]], '');
    expect(out).toBe('| | A / B |\n| --- | --- |\n| x | 1 |');
  });
  test('colspan and rowspan slots are left empty, short rows are padded', () => {
    const out = renderTable(
      [[cell('A', true), cell('B', true), cell('C', true)], [cell('tall', false, 1, 2), cell('x'), cell('y')], [cell('z')], [cell('p'), cell('q'), cell('r')]],
      '',
    );
    expect(out).toBe('| A | B | C |\n| --- | --- | --- |\n| tall | x | y |\n| | z | |\n| p | q | r |');
  });
  test('two header rows are merged per column', () => {
    const out = renderTable(
      [[cell('Name', true, 1, 2), cell('Size', true, 2)], [cell('W', true), cell('H', true)], [cell('a'), cell('1'), cell('2')]],
      'Sizes',
    );
    expect(out).toBe('**Sizes**\n\n| Name | Size / W | Size / H |\n| --- | --- | --- |\n| a | 1 | 2 |');
  });
  test('label and value rows become a list', () => {
    const out = renderTable(
      [[cell('Title', true, 2)], [cell('Born', true), cell('1900')], [cell('Known for:', true), cell('- a\n- b')], [cell('note', false, 2)]],
      '',
    );
    expect(out).toBe('- **Title**\n- **Born:** 1900\n- **Known for:** a, b\n- note');
  });
  test('a table that is mostly spans becomes one line per row', () => {
    const out = renderTable([[cell('Wide', false, 4)], [cell('a'), cell('b')], [cell('Also wide', false, 4)]], '');
    expect(out).toBe('- Wide\n- a · b\n- Also wide');
  });
  test('layout tables give their cells as blocks', () => {
    expect(renderTable([[cell('one')], [cell('two')]], '')).toBe('one\n\ntwo');
    expect(renderTable([[cell('left'), cell('right')]], '', true)).toBe('left\n\nright');
    expect(renderTable([[cell('Code', true), cell('```js\nx\n```')]], '')).toBe('**Code**\n\n```js\nx\n```');
  });
  test('one cell with two paragraphs does not turn a data table into blocks', () => {
    const out = renderTable([[cell('A', true), cell('B', true)], [cell('one\n\ntwo'), cell('2')], [cell('3'), cell('4')]], '');
    expect(out).toBe('| A | B |\n| --- | --- |\n| one two | 2 |\n| 3 | 4 |');
  });
  test('a wide table whose cells hold two short paragraphs stays a table', () => {
    const rows = [[cell('F', true), cell('A', true), cell('B', true)], [cell('x', true), cell('1\n\nnote'), cell('2\n\nnote')], [cell('y', true), cell('3\n\nnote'), cell('No')]];
    expect(renderTable(rows, '')).toBe('| F | A | B |\n| --- | --- | --- |\n| x | 1 note | 2 note |\n| y | 3 note | No |');
  });
  test('a narrow table of paragraphs is a layout table', () => {
    expect(renderTable([[cell('a\n\nb'), cell('c\n\nd')], [cell('e'), cell('f')]], '')).toBe('a\n\nb\n\nc\n\nd\n\ne\n\nf');
  });
  test('empty rows and empty tables vanish', () => {
    expect(renderTable([[cell(''), cell('')]], 'Caption')).toBe('');
    expect(renderTable([], '')).toBe('');
  });
});

describe('tables through the full conversion', () => {
  test('never raw HTML, whatever the table looks like', () => {
    const tables = [
      '<table class="infobox"><tr><th colspan="2">T</th></tr><tr><th>a</th><td>b</td></tr></table>',
      '<table><tr><td><table><tr><td>inner 1</td><td>inner 2</td></tr><tr><td>inner 3</td><td>inner 4</td></tr></table></td><td>outer</td></tr></table>',
      '<table><tr><td rowspan="3">x</td><td colspan="2">y</td></tr><tr><td>z</td></tr></table>',
      '<table><tbody><tr><td><p>para one</p><p>para two</p><ul><li>item</li></ul></td></tr></tbody></table>',
      '<table><caption>C</caption><tr><th>h</th></tr></table>',
    ];
    for (const html of tables) {
      const out = md(html);
      expect(out).not.toMatch(/<\/?(table|tr|td|th|div|tbody|caption)\b/i);
      expect(out).not.toMatch(/[\x01-\x07]/);
      expect(out.length).toBeGreaterThan(0);
    }
  });
  test('nested table: the inner table is rendered first and placed in the outer cell', () => {
    const out = md('<table><tr><th>K</th><th>V</th></tr><tr><td>k</td><td><table><tr><th>x</th><td>1</td></tr></table></td></tr></table>');
    expect(out).toBe('| K | V |\n| --- | --- |\n| k | **x:** 1 |');
  });
  test('a button inside a cell keeps its text, a button elsewhere is dropped', () => {
    expect(md('<table><tr><th>Browser</th><th>Version</th></tr><tr><td>Chrome</td><td><button type="button"><span>66</span></button></td></tr></table><button>Subscribe</button>')).toBe(
      '| Browser | Version |\n| --- | --- |\n| Chrome | 66 |',
    );
  });
  test('tick-icon table: header row stays apart and icons become their labels', () => {
    const yes = '<td><span class="material-icons" role="img" aria-label="Yes" aria-hidden="true" translate="no">check</span></td>';
    const no = '<td><span class="material-icons" role="img" aria-label="No" aria-hidden="true">block</span> (use <a href="/articles/tbt">TBT</a> instead)</td>';
    const html =
      '<table><tbody><tr><td></td><th scope="col">LCP</th><th scope="col">INP</th><th scope="col">CLS</th></tr>' +
      `<tr><th scope="row"><a href="https://developer.chrome.com/docs/crux"> Chrome User Experience Report</a></th>${yes}${yes}${yes}</tr>` +
      `<tr><th scope="row"><a href="https://developer.chrome.com/docs/lighthouse/overview"> Lighthouse</a></th>${yes}${no}${yes}</tr></tbody></table>`;
    expect(md(html)).toBe(
      '| | LCP | INP | CLS |\n| --- | --- | --- | --- |\n' +
        '| [Chrome User Experience Report](https://developer.chrome.com/docs/crux) | Yes | Yes | Yes |\n' +
        '| [Lighthouse](https://developer.chrome.com/docs/lighthouse/overview) | Yes | No (use [TBT](https://example.com/articles/tbt) instead) | Yes |',
    );
  });
  test('icon-only cells use the accessible name, or a tick when there is none', () => {
    const row = (cellHtml: string) => md(`<table><tr><th>F</th><th>V</th></tr><tr><td>a</td><td>${cellHtml}</td></tr><tr><td>b</td><td>x</td></tr></table>`).split('\n')[2];
    expect(row('<img src="data:image/png;base64,AA" alt="Supported">')).toBe('| a | Supported |');
    expect(row('<svg><title>Available</title><path d="M0 0"></path></svg>')).toBe('| a | Available |');
    expect(row('<span title="Partial" class="status-icon"></span>')).toBe('| a | Partial |');
    expect(row('<svg class="tick"><path d="M0 0"></path></svg>')).toBe('| a | ✓ |');
    expect(row('<i class="fa fa-check"></i>')).toBe('| a | ✓ |');
    expect(row('<span> </span>')).toBe('| a | |');
    expect(row('')).toBe('| a | |');
  });
  test('a labelled icon outside a table is written as its label', () => {
    expect(md('<p>Status: <span role="img" aria-label="Done" aria-hidden="true">check</span></p>')).toBe('Status: Done');
  });
  test('links inside cells are still cleaned', () => {
    const out = md('<table><tr><th>Site</th><th>Link</th></tr><tr><td>a</td><td><a href="/p?utm_source=x&id=2">go</a></td></tr></table>');
    expect(out).toContain('[go](https://example.com/p?id=2)');
    expect(out).not.toContain('utm_');
  });
  test('stray rows and cells outside a table leave no markers behind', () => {
    expect(md('<div><tr><td>loose</td></tr></div>')).toBe('loose');
  });
});
