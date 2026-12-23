// Hand-written fixtures that reproduce the structures of real pages (Wikipedia, MDN, GitHub).
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { DOMParser } from 'linkedom';
import { clip, pickTitle, snapshotFromHtml, tidyTitle } from './clip';
import { htmlToMarkdown } from './markdown';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html') as unknown as Document;
const load = (name: string, url: string) =>
  snapshotFromHtml(readFileSync(new URL(`./fixtures/${name}.html`, import.meta.url), 'utf8'), url, parse);
const md = (html: string) => htmlToMarkdown(html, 'https://example.com/a/', { includeImages: true });

/** Lines outside fenced code, with inline code removed: where an HTML tag would be a bug. */
function prose(markdown: string): string {
  let fenced = false;
  return markdown
    .split('\n')
    .filter((line) => {
      if (/^\s*```/.test(line)) {
        fenced = !fenced;
        return false;
      }
      return !fenced;
    })
    .join('\n')
    .replace(/`[^`\n]*`/g, '');
}
const HTML_TAG = /(?<!\\)<\/?[a-zA-Z][^>\n]*>/;

for (const mode of ['article', 'full'] as const) {
  describe(`Wikipedia-style article (${mode})`, () => {
    const out = clip(load('wiki', 'https://en.wikipedia.org/wiki/Markdown'), { mode, includeImages: true, parse });

    test('title has no site suffix', () => {
      expect(out.title).toBe('Markdown');
    });
    test('no raw HTML and no table markers', () => {
      expect(prose(out.body)).not.toMatch(HTML_TAG);
      expect(out.body).not.toContain('joplin');
      expect(out.body).not.toMatch(/[\x01-\x07]/);
    });
    test('infobox with colspan becomes label and value lines', () => {
      expect(out.body).toContain('- **Initial release:** March 9, 2004');
      expect(out.body).toContain('- **Related**');
      expect(out.body).toContain('- **Developed by:** [John Gruber](https://en.wikipedia.org/wiki/John_Gruber), [Aaron Swartz](https://en.wikipedia.org/wiki/Aaron_Swartz)');
      expect(out.body).toContain('- **Website:** [daringfireball.net/projects/markdown/](https://daringfireball.net/projects/markdown/)');
    });
    test('data table with a two-row header becomes one GFM table', () => {
      expect(out.body).toContain(
        '**Implementations**\n\n| Name | Extensions / Tables | Extensions / Task lists |\n| --- | --- | --- |\n| [CommonMark](https://en.wikipedia.org/wiki/CommonMark) | No | No |\n| GitHub Flavored Markdown | Yes | Yes \\| checkboxes |',
      );
    });
    test('table holding code blocks keeps them as fenced blocks with the language', () => {
      expect(out.body).toContain('**Text using Markdown syntax**');
      expect(out.body).toContain('```md\nHeading\n=======\n\nText attributes _italic_, **bold**.\n```');
      expect(out.body).toContain('```html\n<h1>Heading</h1>\n\n<p>Text attributes <em>italic</em>.</p>\n```');
    });
    test('navbox, sidebar, maintenance box, contents box and category links are dropped', () => {
      for (const gone of ['NAVBOX', 'SIDEBAR', 'needs additional citations', 'Contents', 'Categories', 'Main page']) {
        expect(out.body).not.toContain(gone);
      }
    });
    test('boilerplate marked noprint is dropped', () => {
      expect(out.body).not.toContain('From Wikipedia, the free encyclopedia');
    });
    test('headings are plain, without edit links', () => {
      expect(out.body).toContain('\n## History\n');
      expect(out.body).toContain('\n## References\n');
      expect(out.body).not.toMatch(/^#+ .*(\[|edit)/m);
    });
    test('every link is free of tracking parameters, including citations', () => {
      expect(out.body).not.toContain('utm_');
      expect(out.body).toContain('["The Markdown File Extension"](https://daringfireball.net/linked/2014/01/08/markdown-extension)');
    });
    test('footnote markers stay as short text and back-links are dropped', () => {
      expect(out.body).toContain('easy-to-read markup language.\\[9\\] Markdown is widely used');
      expect(out.body).not.toContain('cite_note');
      expect(out.body).not.toContain('cite_ref');
    });
    test('tag-like text in prose is escaped, in code it is literal', () => {
      expect(out.body).toContain('such as `<div>` literally, or the text \\<br> in a sentence');
    });
  });

  describe(`MDN-style reference page (${mode})`, () => {
    const out = clip(load('mdn', 'https://developer.mozilla.org/en-US/docs/Web/API/Clipboard_API'), { mode, includeImages: true, parse });

    test('title is the main heading, without section and site suffix', () => {
      expect(out.title).toBe('Clipboard API');
      expect(out.site).toBe('MDN Web Docs');
    });
    test('headings that wrap a link are plain text, permalink markers are dropped', () => {
      expect(out.body).toContain('\n## Concepts and usage\n');
      expect(out.body).toContain('\n### Accessing the clipboard\n');
      expect(out.body).not.toMatch(/^#+ .*[\[\]#(]/m);
    });
    test('code examples are fenced with the language taken from the pre class', () => {
      expect(out.body).toContain('```js\nnavigator.clipboard\n  .readText()\n  .then((clipText) => (document.querySelector(".editor").innerText += clipText));\n```');
      expect(out.body).toContain('```html\n<div class="editor"></div>\n```');
    });
    test('the language label and copy button above a code block are dropped', () => {
      expect(out.body).not.toMatch(/^(js|html|Copy)$/m);
    });
    test('compatibility table with a grouped header', () => {
      expect(out.body).toContain('| | desktop / Chrome | desktop / Firefox |\n| --- | --- | --- |\n| [`Clipboard`](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard) | 66 | 63 footnote |\n| `read` | 76 | 127 |');
    });
    test('no raw HTML outside code', () => {
      expect(prose(out.body)).not.toMatch(HTML_TAG);
    });
  });
}

for (const mode of ['article', 'full'] as const) {
  describe(`web.dev-style tick tables (${mode})`, () => {
    const out = clip(load('vitals', 'https://web.dev/articles/vitals'), { mode, includeImages: true, parse });

    test('title drops both trailing segments down to the main heading', () => {
      expect(out.title).toBe('Web Vitals');
    });
    test('header row without thead: data rows are not merged into it, ticks become "Yes"', () => {
      expect(out.body).toContain(
        '| | LCP | INP | CLS |\n| --- | --- | --- | --- |\n' +
          '| [Chrome User Experience Report](https://developer.chrome.com/docs/crux) | Yes | Yes | Yes |\n' +
          '| [Chrome DevTools](https://developer.chrome.com/docs/devtools/performance/overview#compare) | Yes | Yes | Yes |\n' +
          '| [PageSpeed Insights](https://developers.google.com/speed/pagespeed/insights/) | Yes | Yes | Yes |',
      );
    });
    test('header row in thead, and a cell that mixes an icon with text', () => {
      expect(out.body).toContain(
        '| | LCP | INP | CLS |\n| --- | --- | --- | --- |\n' +
          '| [Chrome DevTools](https://developer.chrome.com/docs/devtools) | Yes | Yes | Yes |\n' +
          '| [Lighthouse](https://developer.chrome.com/docs/lighthouse/overview) | Yes | No (use [TBT](https://web.dev/articles/tbt) instead) | Yes |',
      );
    });
    test('the icon font ligature text is not printed', () => {
      expect(out.body).not.toMatch(/\bcheck\b|\bblock\b/);
      expect(out.body).not.toContain(' / [');
    });
  });
}

describe('headings', () => {
  test('anchors inside h1 to h6 are unwrapped', () => {
    expect(md('<h2><a href="#x">Linked heading</a></h2>')).toBe('## Linked heading');
    expect(md('<h3>Mixed <a href="/docs">link</a> and <code>code</code></h3>')).toBe('### Mixed link and `code`');
  });
  test('permalink markers are dropped', () => {
    for (const marker of ['#', '¶', '§', '[edit]', 'edit', 'Permalink']) {
      expect(md(`<h2>Title <a class="anchor" href="#title">${marker}</a></h2>`)).toBe('## Title');
    }
    expect(md('<h2><a href="#t" class="anchor"><svg></svg></a>Title</h2>')).toBe('## Title');
    expect(md('<h2><a href="#edit">Edit</a></h2>')).toBe('## Edit');
  });
  test('GitHub-style heading wrapper', () => {
    expect(md('<div class="markdown-heading"><h2 class="heading-element">Install</h2><a id="user-content-install" class="anchor" aria-label="Permalink: Install" href="#install"><svg class="octicon"><path d="M0 0"></path></svg></a></div>')).toBe('## Install');
  });
  test('links outside headings are untouched', () => {
    expect(md('<p><a href="#x">edit</a></p>')).toBe('[edit](https://example.com/a/#x)');
  });
});

describe('code blocks in the wild', () => {
  test('GitHub: language on the wrapper div, copy button ignored', () => {
    const html =
      '<div class="highlight highlight-source-js notranslate position-relative overflow-auto" dir="auto"><pre><span class="pl-k">var</span> <span class="pl-s1">service</span> <span class="pl-c1">=</span> <span class="pl-k">new</span> <span class="pl-v">TurndownService</span>()</pre>' +
      '<div class="zeroclipboard-container"><clipboard-copy aria-label="Copy" value="x"><svg></svg></clipboard-copy></div></div>';
    expect(md(html)).toBe('```js\nvar service = new TurndownService()\n```');
  });
  test('MDN: brush class on the pre', () => {
    expect(md('<pre class="brush: css notranslate"><code>a { color: red; }</code></pre>')).toBe('```css\na { color: red; }\n```');
  });
  test('MediaWiki: language in a compound class name', () => {
    expect(md('<div class="mw-highlight mw-highlight-lang-python mw-content-ltr"><pre>print(1)</pre></div>')).toBe('```python\nprint(1)\n```');
  });
  test('a language label is only dropped when it is a short single word', () => {
    expect(md('<span class="language-name">js</span><p>x</p>')).toBe('x');
    expect(md('<p class="language-note">Available in many languages</p>')).toBe('Available in many languages');
    expect(md('<code class="language-js">let a</code>')).toBe('`let a`');
  });
});

describe('noise around links, images and code', () => {
  test('image addresses lose tracking parameters too', () => {
    expect(md('<img alt="logo" src="//upload.example.org/a.png?utm_source=en.example.org&utm_campaign=parser&w=120">')).toBe('![logo](https://upload.example.org/a.png?w=120)');
  });
  test('titles that repeat the text or run long are dropped, real ones are kept', () => {
    expect(md('<a href="/wiki/Blog" title="Blog">blog</a>')).toBe('[blog](https://example.com/wiki/Blog)');
    expect(md('<a href="/x" title="' + 'long commit message with a <code> tag '.repeat(4) + '">x</a>')).toBe('[x](https://example.com/x)');
    expect(md('<a href="/x" title="Read the guide">x</a>')).toBe('[x](https://example.com/x "Read the guide")');
  });
  test('a toolbar above a code block is dropped, a caption is kept', () => {
    const toolbar = '<div class="code-example"><div class="example-header"><span>Copy</span><mdn-button>Play</mdn-button></div><pre class="brush: js"><code>let a = 1;</code></pre></div>';
    expect(md(toolbar)).toBe('```js\nlet a = 1;\n```');
    expect(md('<div><div>app.js</div><pre><code>let a = 1;</code></pre></div>')).toBe('app.js\n\n```\nlet a = 1;\n```');
    expect(md('<div><p>Example:</p><pre><code>x</code></pre></div>')).toBe('Example:\n\n```\nx\n```');
  });
});

describe('titles', () => {
  test('tidyTitle strips a trailing site segment', () => {
    expect(tidyTitle('Markdown - Wikipedia', 'en.wikipedia.org', 'https://en.wikipedia.org/wiki/Markdown')).toBe('Markdown');
    expect(tidyTitle('Clipboard API - Web APIs | MDN', 'MDN Web Docs')).toBe('Clipboard API - Web APIs');
    expect(tidyTitle('Post title | The Example Blog', 'The Example Blog')).toBe('Post title');
    expect(tidyTitle('Releases · mixmark-io/turndown · GitHub', 'GitHub')).toBe('Releases · mixmark-io/turndown');
  });
  test('tidyTitle strips a leading site segment', () => {
    expect(tidyTitle('GitHub - mixmark-io/turndown: An HTML to Markdown converter', 'GitHub')).toBe('mixmark-io/turndown: An HTML to Markdown converter');
    expect(tidyTitle('Wikipedia - Markdown', '', 'https://en.wikipedia.org/wiki/Markdown')).toBe('Markdown');
    expect(tidyTitle('GitHub - owner/project: A tool · GitHub', 'GitHub')).toBe('owner/project: A tool');
  });
  test('tidyTitle keeps segments that are not the site', () => {
    expect(tidyTitle('Cats - Dogs', 'Example', 'https://example.com/')).toBe('Cats - Dogs');
    expect(tidyTitle('Rust - The Book', 'docs', 'https://doc.rust-lang.org/')).toBe('Rust - The Book');
    expect(tidyTitle('Plain', 'Plain')).toBe('Plain');
  });
  test('pickTitle prefers the main heading when the page title starts with it', () => {
    expect(pickTitle('Clipboard API - Web APIs | MDN', 'Clipboard API', 'Clipboard API - Web APIs', 'MDN Web Docs', '')).toBe('Clipboard API');
    expect(pickTitle('Markdown - Wikipedia', ' Markdown ', '', '', 'https://en.wikipedia.org/wiki/Markdown')).toBe('Markdown');
    expect(pickTitle('Exact', 'Exact', '', '', '')).toBe('Exact');
  });
  test('pickTitle falls back to the article title, then the page title', () => {
    expect(pickTitle('Big news today | The Paper', 'Welcome', 'Big news today', 'The Paper', '')).toBe('Big news today');
    expect(pickTitle('Big news today | The Paper', '', '', 'The Paper', '')).toBe('Big news today');
    expect(pickTitle('Markdownish - Wikipedia', 'Markdown', '', '', 'https://en.wikipedia.org/x')).toBe('Markdownish');
  });
});
