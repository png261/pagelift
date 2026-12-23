import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_TEMPLATE,
  OBSIDIAN_TEMPLATE,
  buildDocument,
  countStats,
  fileNameFor,
  htmlToMarkdown,
  isoDate,
  renderTemplate,
} from './markdown';

const BASE = 'https://example.com/docs/guide/page.html';
const md = (html: string, includeImages = true) => htmlToMarkdown(html, BASE, { includeImages });

describe('htmlToMarkdown: text structure', () => {
  test('headings use ATX style at every level', () => {
    expect(md('<h1>One</h1><h2>Two</h2><h3>Three</h3><h6>Six</h6>')).toBe('# One\n\n## Two\n\n### Three\n\n###### Six');
  });
  test('paragraphs, emphasis, strikethrough and inline code', () => {
    expect(md('<p>A <strong>bold</strong> and <em>soft</em> <del>gone</del> <code>x = 1</code></p><p>Next</p>')).toBe(
      'A **bold** and *soft* ~~gone~~ `x = 1`\n\nNext',
    );
  });
  test('nested unordered lists indent by two spaces', () => {
    expect(md('<ul><li>one<ul><li>inner <b>b</b><ul><li>deep</li></ul></li></ul></li><li>two</li></ul>')).toBe(
      '- one\n  - inner **b**\n    - deep\n- two',
    );
  });
  test('ordered lists number from the start attribute and nest under the text', () => {
    expect(md('<ol start="3"><li>a</li><li>b<ol><li>c</li></ol></li></ol>')).toBe('3. a\n4. b\n   1. c');
  });
  test('task lists', () => {
    expect(md('<ul><li><input type="checkbox" checked> done</li><li><input type="checkbox"> todo</li></ul>')).toBe(
      '- [x] done\n- [ ] todo',
    );
  });
  test('blockquotes keep their paragraphs', () => {
    expect(md('<blockquote><p>first</p><p>second</p></blockquote>')).toBe('> first\n>\n> second');
  });
  test('horizontal rules', () => {
    expect(md('<p>a</p><hr><p>b</p>')).toBe('a\n\n---\n\nb');
  });
  test('empty input gives an empty string', () => {
    expect(md('')).toBe('');
    expect(md('  \n ')).toBe('');
    expect(md('<div><span> </span></div>')).toBe('');
  });
  test('the same input always gives the same output', () => {
    const html = '<h2>T</h2><p><a href="x">y</a></p>';
    expect(md(html)).toBe(md(html));
  });
});

describe('htmlToMarkdown: links', () => {
  test('relative links become absolute', () => {
    expect(md('<a href="other.html">a</a> <a href="/root">b</a> <a href="../up#s">c</a> <a href="//cdn.example.net/x">d</a>')).toBe(
      '[a](https://example.com/docs/guide/other.html) [b](https://example.com/root) [c](https://example.com/docs/up#s) [d](https://cdn.example.net/x)',
    );
  });
  test('in-page anchors point at the page', () => {
    expect(md('<a href="#part">part</a>')).toBe('[part](https://example.com/docs/guide/page.html#part)');
  });
  test('tracking parameters are removed and the others are kept', () => {
    expect(md('<a href="https://shop.example/p?id=7&utm_source=mail&utm_campaign=x&fbclid=abc&gclid=1#top">buy</a>')).toBe(
      '[buy](https://shop.example/p?id=7#top)',
    );
  });
  test('tracking parameters can be kept on request', () => {
    expect(htmlToMarkdown('<a href="/p?utm_source=x">a</a>', BASE, { includeImages: true, stripTracking: false })).toBe(
      '[a](https://example.com/p?utm_source=x)',
    );
  });
  test('titles are kept and brackets in addresses are encoded', () => {
    expect(md('<a href="https://en.wikipedia.org/wiki/Tide_(sea)" title="About tides">Tide</a>')).toBe(
      '[Tide](https://en.wikipedia.org/wiki/Tide_%28sea%29 "About tides")',
    );
  });
  test('script links and empty links do not produce a link', () => {
    expect(md('<p><a href="javascript:void(0)">menu</a> <a href="https://a.example/"></a>end</p>')).toBe('menu end');
  });
  test('mailto links are left alone', () => {
    expect(md('<a href="mailto:hi@example.com">write</a>')).toBe('[write](mailto:hi@example.com)');
  });
});

describe('htmlToMarkdown: images', () => {
  const html = '<p>Before <img src="img/a.png" alt="A  chart"> after</p>';
  test('images on: relative sources become absolute', () => {
    expect(md(html)).toBe('Before ![A chart](https://example.com/docs/guide/img/a.png) after');
  });
  test('images off: they are dropped', () => {
    expect(md(html, false)).toBe('Before after');
  });
  test('a link that only wraps an image disappears with images off', () => {
    const linked = '<p>x <a href="/big"><img src="/t.png" alt="t"></a> y</p>';
    expect(md(linked)).toBe('x [![t](https://example.com/t.png)](https://example.com/big) y');
    expect(md(linked, false)).toBe('x y');
  });
  test('lazy images use data-src, inline data images are skipped', () => {
    expect(md('<img data-src="/lazy.jpg" alt="lazy">')).toBe('![lazy](https://example.com/lazy.jpg)');
    expect(md('<p>a<img src="data:image/png;base64,AAAA" alt="dot">b</p>')).toBe('ab');
  });
});

describe('htmlToMarkdown: code', () => {
  test('fenced block with the language from the code class', () => {
    expect(md('<pre><code class="language-js">const a = 1;\n  if (a) { run(); }\n</code></pre>')).toBe(
      '```js\nconst a = 1;\n  if (a) { run(); }\n```',
    );
  });
  test('language from other common markers', () => {
    expect(md('<pre class="lang-rust"><code>fn main() {}</code></pre>')).toBe('```rust\nfn main() {}\n```');
    expect(md('<div class="highlight highlight-source-python"><pre>print(1)</pre></div>')).toBe('```python\nprint(1)\n```');
    expect(md('<pre data-language="sql">select 1</pre>')).toBe('```sql\nselect 1\n```');
  });
  test('no language gives a plain fence, and markup inside is not escaped', () => {
    expect(md('<pre><code>a * b_c &lt;div&gt; [x](y)\n\n\nend</code></pre>')).toBe('```\na * b_c <div> [x](y)\n\n\nend\n```');
  });
  test('the fence grows when the code contains a fence', () => {
    expect(md('<pre><code>```\ninner\n```</code></pre>')).toBe('````\n```\ninner\n```\n````');
  });
});

describe('htmlToMarkdown: tables', () => {
  test('table with a header row', () => {
    const out = md('<table><thead><tr><th>Phase</th><th>Range</th></tr></thead><tbody><tr><td>Spring</td><td>4.2 m</td></tr><tr><td>Neap</td><td>1.8 m</td></tr></tbody></table>');
    const rows = out.split('\n').map((row) => row.split('|').map((cell) => cell.trim()).filter(Boolean));
    expect(rows).toEqual([['Phase', 'Range'], ['---', '---'], ['Spring', '4.2 m'], ['Neap', '1.8 m']]);
    for (const row of out.split('\n')) expect(row.startsWith('|') && row.endsWith('|')).toBe(true);
  });
  test('pipes inside cells are escaped once', () => {
    const out = md('<table><tr><th>a</th><th>b</th></tr><tr><td>x | y</td><td>z</td></tr></table>');
    expect(out).toContain('x \\| y');
    expect(out).not.toContain('\\\\|');
  });
});

describe('htmlToMarkdown: clutter', () => {
  test('scripts, styles, navigation and forms controls are removed', () => {
    const html =
      '<nav><a href="/">Home</a></nav><script>alert(1)</script><style>p{color:red}</style><noscript>enable js</noscript>' +
      '<p>Kept</p><button>Subscribe</button><iframe src="https://ads.example"></iframe><svg><text>icon</text></svg>';
    expect(md(html)).toBe('Kept');
  });
  test('blocks that look like adverts are removed', () => {
    for (const name of ['ad', 'ads', 'ad-slot', 'ad_banner', 'advertisement', 'adsbygoogle', 'sponsored', 'sidebar-ad', 'google_ads_frame']) {
      expect(md(`<p>Kept</p><div class="${name}"><p>Buy now</p></div>`)).toBe('Kept');
    }
    expect(md('<p>Kept</p><div id="ad-top">Buy now</div>')).toBe('Kept');
  });
  test('ordinary class names that merely contain "ad" are kept', () => {
    for (const name of ['header', 'shadow', 'download', 'padding', 'thread', 'address', 'roadmap', 'lead']) {
      expect(md(`<div class="${name}"><p>Kept</p></div>`)).toBe('Kept');
    }
  });
  test('hidden elements are removed', () => {
    expect(md('<p>Kept</p><div hidden>no</div><span aria-hidden="true">no</span><div role="navigation">no</div>')).toBe('Kept');
  });
  test('blank lines are collapsed outside code only', () => {
    expect(md('<p>a</p><div><div><br><br></div></div><p>b</p>')).toBe('a\n\nb');
  });
});

describe('header and template', () => {
  const meta = { title: '  How  Tides Work ', url: 'https://example.com/tides', site: 'Harbour Notes', date: '2026-03-09' };

  test('renderTemplate fills all four placeholders, every time they appear', () => {
    expect(renderTemplate('{title}|{url}|{date}|{site}|{title}', meta)).toBe(
      'How Tides Work|https://example.com/tides|2026-03-09|Harbour Notes|How Tides Work',
    );
  });
  test('unknown placeholders are left as written', () => {
    expect(renderTemplate('{author} {Title} {title}', meta)).toBe('{author} {Title} How Tides Work');
  });
  test('values are inserted literally', () => {
    expect(renderTemplate('{title}', { ...meta, title: 'Cost: $& {url}' })).toBe('Cost: $& {url}');
  });
  test('default header: title and source link, then the body', () => {
    expect(buildDocument('Body text', meta, { includeHeader: true })).toBe(
      '# How Tides Work\n\nSource: [Harbour Notes](https://example.com/tides)\n\nBody text\n',
    );
    expect(renderTemplate(DEFAULT_TEMPLATE, meta)).toBe('# How Tides Work\n\nSource: [Harbour Notes](https://example.com/tides)');
  });
  test('a body that starts with the same title does not repeat it', () => {
    expect(buildDocument('# how tides work\n\nBody', meta, { includeHeader: true })).toBe(
      '# How Tides Work\n\nSource: [Harbour Notes](https://example.com/tides)\n\nBody\n',
    );
    expect(buildDocument('Skip to content\n\n# How Tides Work\n\nBody', meta, { includeHeader: true })).toBe(
      '# How Tides Work\n\nSource: [Harbour Notes](https://example.com/tides)\n\nSkip to content\n\nBody\n',
    );
    expect(buildDocument('# Another heading\n\nBody', meta, { includeHeader: true })).toContain('\n\n# Another heading\n\nBody\n');
    expect(buildDocument('# How Tides Work\n\nBody', meta, { includeHeader: true, template: 'Clipped: {title}' })).toBe(
      'Clipped: How Tides Work\n\n# How Tides Work\n\nBody\n',
    );
    expect(buildDocument('# How Tides Work\n\nBody', meta, { includeHeader: false })).toBe('# How Tides Work\n\nBody\n');
  });
  test('header off: body only', () => {
    expect(buildDocument('\nBody text\n\n', meta, { includeHeader: false })).toBe('Body text\n');
    expect(buildDocument('', meta, { includeHeader: false })).toBe('');
  });
  test('custom template replaces the default header', () => {
    expect(buildDocument('Body', meta, { includeHeader: true, template: '> {site}, {date}\n' })).toBe(
      '> Harbour Notes, 2026-03-09\n\nBody\n',
    );
  });
  test('a blank template falls back to the default header', () => {
    expect(buildDocument('Body', meta, { includeHeader: true, template: '  \n' })).toStartWith('# How Tides Work\n');
  });
  test('Obsidian front matter preset', () => {
    expect(buildDocument('Body', meta, { includeHeader: true, template: OBSIDIAN_TEMPLATE })).toBe(
      '---\ntitle: "How Tides Work"\nsource: https://example.com/tides\nsite: Harbour Notes\nclipped: 2026-03-09\n---\n\n# How Tides Work\n\nBody\n',
    );
  });
});

describe('small helpers', () => {
  test('countStats counts words and estimates tokens as characters / 4', () => {
    expect(countStats('')).toEqual({ words: 0, characters: 0, tokens: 0 });
    expect(countStats('  one two\nthree  ')).toEqual({ words: 3, characters: 13, tokens: 4 });
    expect(countStats('abcd').tokens).toBe(1);
    expect(countStats('abcde').tokens).toBe(2);
  });
  test('fileNameFor makes a safe .md name', () => {
    expect(fileNameFor('How Tides Work | Harbour: Notes?')).toBe('How Tides Work Harbour Notes.md');
    expect(fileNameFor('a/b\\c')).toBe('a b c.md');
    expect(fileNameFor('   ')).toBe('page.md');
    expect(fileNameFor('..hidden')).toBe('hidden.md');
    expect(fileNameFor('x'.repeat(200))).toBe('x'.repeat(80) + '.md');
  });
  test('isoDate uses the local calendar date', () => {
    expect(isoDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});
