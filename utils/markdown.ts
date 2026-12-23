import TurndownService from 'turndown';
import { strikethrough, taskListItems } from '@joplin/turndown-plugin-gfm';
import { markCaption, markCell, markRow, parseMarked, renderTable, stripMarkers } from './tables';
import { cleanUrl, resolveUrl } from './url';

export interface ConvertOptions {
  /** Keep images as ![alt](url). When false they are dropped. */
  includeImages: boolean;
  /** Remove tracking parameters from link targets. Defaults to true. */
  stripTracking?: boolean;
}

const REMOVED_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'NAV', 'IFRAME', 'OBJECT', 'EMBED', 'CANVAS', 'SVG',
  'BUTTON', 'SELECT', 'TEXTAREA', 'DIALOG', 'LINK', 'META', 'HEAD', 'TITLE',
]);
const PROTECTED_TAGS = new Set(['HTML', 'BODY', 'MAIN', 'ARTICLE']);
const REMOVED_ROLES = new Set(['navigation', 'search', 'dialog', 'alertdialog']);
const AD_NAME = /^(?:ads?|advert\w*|adsbygoogle|sponsored|sponsor|ad[-_].+|.+[-_]ads?|google[-_]?ads?.*)$/i;

/**
 * Class or id names that mark page furniture rather than content: print-hidden parts, navigation boxes,
 * maintenance notices, tables of contents and "edit" links. Matched as whole names, ignoring case.
 */
const BOILERPLATE_NAMES = new Set([
  'noprint', 'sitesub', 'navbox', 'vertical-navbox', 'sidebar', 'metadata', 'ambox', 'toc', 'catlinks',
  'mw-editsection', 'mw-jump-link', 'mw-cite-backlink',
]);

/** True for elements whose class or id marks them as an advert or as page furniture. */
export function isAdLike(node: Element): boolean {
  if (PROTECTED_TAGS.has(node.nodeName.toUpperCase())) return false;
  const names = `${node.getAttribute('class') ?? ''} ${node.getAttribute('id') ?? ''}`.split(/\s+/);
  return names.some((name) => name !== '' && (AD_NAME.test(name) || BOILERPLATE_NAMES.has(name.toLowerCase())));
}

function ancestor(node: Node, test: (name: string) => boolean): Node | null {
  for (let parent = node.parentNode; parent; parent = parent.parentNode) {
    if (test(parent.nodeName.toUpperCase())) return parent;
  }
  return null;
}
const hasAncestor = (node: Node, test: (name: string) => boolean) => ancestor(node, test) !== null;
/**
 * The bar of buttons ("Copy", "Run") that sits above a code block: a short div that holds a button or
 * a web component and is the only thing next to the pre inside their wrapper.
 */
function isCodeToolbar(node: HTMLElement): boolean {
  if (node.nodeName.toUpperCase() !== 'DIV') return false;
  const parent = node.parentNode as HTMLElement | null;
  const next = node.nextElementSibling;
  if (!parent || !next || next.nodeName.toUpperCase() !== 'PRE' || parent.children.length !== 2) return false;
  if ((node.textContent ?? '').trim().length > 60) return false;
  return Array.from(node.querySelectorAll('*')).some((el) => {
    const name = el.nodeName.toUpperCase();
    return name === 'BUTTON' || name.includes('-') || el.getAttribute('role') === 'button';
  });
}

function isLabelledIcon(node: HTMLElement): boolean {
  if (node.nodeName.toUpperCase() === 'IMG' || (node.getAttribute('role') ?? '').toLowerCase() !== 'img') return false;
  return (node.getAttribute('aria-label') ?? '').trim() !== '';
}

/**
 * Text for a table cell that has no text of its own: the accessible name of the icon in it
 * (alt, aria-label, title, or an svg title), or a tick when there is an icon without any name.
 */
function iconText(cell: HTMLElement): string {
  const icons = Array.from(cell.querySelectorAll('img, svg, i, [role="img"], [aria-label], [title], [class*="icon"]'));
  for (const el of [cell, ...icons]) {
    if (el !== cell && el.nodeName.toUpperCase() === 'SVG') {
      const title = Array.from(el.children).find((child) => child.nodeName.toUpperCase() === 'TITLE')?.textContent?.trim();
      if (title) return title;
    }
    for (const name of el === cell ? ['aria-label'] : ['alt', 'aria-label', 'title']) {
      const value = (el.getAttribute(name) ?? '').replace(/\s+/g, ' ').trim();
      if (value) return value;
    }
  }
  return icons.length > 0 ? '✓' : '';
}

/** Footnote markers: [1], [a], [note 2]. */
const FOOTNOTE_TEXT = /^\[(?:\w{1,3}|\w+ \d{1,3})\]$/;
const isHeadingName = (name: string) => /^H[1-6]$/.test(name);
/** Link texts that are only a permalink marker next to a heading. */
const PERMALINK_TEXT = /^(?:#|¶|§|🔗|\[?edit\]?|permalink)?$/i;

function looksLikeClutter(node: HTMLElement): boolean {
  const tag = node.nodeName.toUpperCase();
  // A button inside a table cell usually wraps the cell's value, so its text is kept.
  if (tag === 'BUTTON' && hasAncestor(node, (n) => n === 'TD' || n === 'TH')) return false;
  if (REMOVED_TAGS.has(tag)) return true;
  if (PROTECTED_TAGS.has(tag)) return false;
  if (node.getAttribute('hidden') !== null || node.getAttribute('aria-hidden') === 'true') return true;
  if (REMOVED_ROLES.has((node.getAttribute('role') ?? '').toLowerCase())) return true;
  return isAdLike(node) || isLanguageLabel(node) || isCodeToolbar(node);
}

const LANGUAGE = /(?:^|[\s-])(?:language|lang|highlight-source|brush:)[-\s]?([\w+#.-]+)/i;
/** A small label such as "js" that sites print above a code block, which the fence already says. */
const LANGUAGE_LABEL_CLASS = /(?:^|[\s_-])lang(?:uage)?(?:[\s_-]|$)/i;
function isLanguageLabel(node: HTMLElement): boolean {
  if (node.nodeName.toUpperCase() === 'CODE' || node.firstElementChild) return false;
  if (!LANGUAGE_LABEL_CLASS.test(node.getAttribute('class') ?? '')) return false;
  return /^[\w+#.-]{1,14}$/.test((node.textContent ?? '').trim()) && !hasAncestor(node, (n) => n === 'PRE');
}

function languageOf(pre: HTMLElement): string {
  const candidates = [pre.firstElementChild, pre, pre.parentElement];
  for (const el of candidates) {
    const match = (el?.getAttribute('class') ?? '').match(LANGUAGE);
    if (match?.[1]) return match[1].toLowerCase();
  }
  return pre.getAttribute('data-language') ?? pre.getAttribute('data-lang') ?? '';
}

const escapeLinkUrl = (url: string) => url.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/ /g, '%20');
/** Link and image titles, left out when they only repeat the text or are too long to be a real title. */
const titlePart = (title: string | null, label = '') => {
  const text = (title ?? '').replace(/\s+/g, ' ').trim();
  const plain = (s: string) => s.replace(/[\\`*_\[\]]/g, '').trim().toLowerCase();
  if (text.length > 80 || plain(text) === plain(label)) return '';
  return text ? ` "${text.replace(/"/g, '\\"')}"` : '';
};

function createService(baseUrl: string, options: ConvertOptions): TurndownService {
  const stripTracking = options.stripTracking !== false;
  const service = new TurndownService({
    headingStyle: 'atx',
    hr: '---',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    fence: '```',
    emDelimiter: '*',
    strongDelimiter: '**',
    linkStyle: 'inlined',
  });
  // Strikethrough and task lists come from the GFM plugin. Tables are handled below, because the plugin
  // falls back to raw HTML for tables it cannot express.
  service.use([strikethrough, taskListItems]);

  // Text such as "<div>" in prose must not turn into a live HTML tag in the Markdown.
  const escape = service.escape.bind(service);
  service.escape = (text: string) => escape(text).replace(/<(?=[a-zA-Z/!?])/g, '\\<');

  const span = (node: Node, name: string) => Number((node as HTMLElement).getAttribute(name) ?? '1') || 1;
  service.addRule('tableCell', {
    filter: ['th', 'td'],
    replacement: (content, node) => {
      const section = ancestor(node, (n) => n === 'THEAD' || n === 'TBODY' || n === 'TFOOT' || n === 'TABLE');
      const kind = section?.nodeName.toUpperCase() === 'THEAD' ? 'head' : node.nodeName.toUpperCase() === 'TH' ? 'header' : 'data';
      // A cell that shows only an icon (a tick, a cross) still has to say something.
      const text = content.trim() === '' ? iconText(node as HTMLElement) : content;
      return markCell(text, kind, span(node, 'colspan'), span(node, 'rowspan'));
    },
  });
  service.addRule('tableRow', { filter: 'tr', replacement: (content) => markRow(content) });
  service.addRule('tableCaption', { filter: 'caption', replacement: (content) => markCaption(content) });
  service.addRule('table', {
    filter: 'table',
    replacement: (content, node) => {
      const { rows, caption } = parseMarked(content);
      const role = ((node as HTMLElement).getAttribute('role') ?? '').toLowerCase();
      const table = renderTable(rows, caption, role === 'presentation' || role === 'none');
      return table ? `\n\n${table}\n\n` : '';
    },
  });

  // Turndown pads list markers to four columns ("-   item"). Use the common "- item" form instead.
  service.addRule('listItem', {
    filter: 'li',
    replacement: (content, node) => {
      const parent = node.parentNode as HTMLElement | null;
      let marker = '- ';
      if (parent?.nodeName === 'OL') {
        const start = Number(parent.getAttribute('start') ?? '1') || 1;
        const index = Array.prototype.filter
          .call(parent.childNodes, (child: Node) => child.nodeName === 'LI')
          .indexOf(node);
        marker = `${start + Math.max(index, 0)}. `;
      }
      const body = content
        .replace(/^\n+/, '')
        .replace(/\n+$/, '')
        .replace(/^(\[[ x]\])\s+/, '$1 ')
        .replace(/\n/g, '\n' + ' '.repeat(marker.length));
      return marker + body + (node.nextSibling ? '\n' : '');
    },
  });

  service.addRule('link', {
    filter: (node) => node.nodeName === 'A' && node.getAttribute('href') !== null,
    replacement: (content, node) => {
      const text = content.trim();
      if (!text) return '';
      const el = node as HTMLElement;
      const href = (el.getAttribute('href') ?? '').trim();
      // Headings stay plain text: the linked words are kept, a bare permalink marker is dropped.
      const heading = ancestor(node, isHeadingName);
      if (heading) {
        const wholeHeading = (heading.textContent ?? '').trim() === (node.textContent ?? '').trim();
        return !wholeHeading && PERMALINK_TEXT.test(text.replace(/\\/g, '')) ? '' : content;
      }
      // Footnote markers such as [1] stay as text instead of becoming long links back into the page.
      const resolved = resolveUrl(href, baseUrl);
      if (!resolved) return content;
      const samePage = href.startsWith('#') || (resolved.includes('#') && resolved.split('#')[0] === baseUrl.split('#')[0]);
      if (samePage && (hasAncestor(node, (n) => n === 'SUP') || FOOTNOTE_TEXT.test(text.replace(/\\/g, '')))) return content;
      const url = stripTracking ? cleanUrl(resolved) : resolved;
      // A link cannot span lines in Markdown.
      const label = text.replace(/\n+/g, ' ');
      return `[${label}](${escapeLinkUrl(url)}${titlePart(el.getAttribute('title'), label)})`;
    },
  });

  service.addRule('image', {
    filter: 'img',
    replacement: (_content, node) => {
      if (!options.includeImages) return '';
      const el = node as HTMLElement;
      const source = el.getAttribute('src') || el.getAttribute('data-src') || '';
      const resolved = resolveUrl(source, baseUrl);
      if (!resolved) return '';
      const alt = (el.getAttribute('alt') ?? '').replace(/\s+/g, ' ').replace(/([\[\]])/g, '\\$1').trim();
      return `![${alt}](${escapeLinkUrl(stripTracking ? cleanUrl(resolved) : resolved)}${titlePart(el.getAttribute('title'), alt)})`;
    },
  });

  service.addRule('codeBlock', {
    filter: 'pre',
    replacement: (_content, node) => {
      const el = node as HTMLElement;
      const code = (el.textContent ?? '').replace(/\n+$/, '');
      if (!code.trim()) return '';
      let size = 3;
      for (const run of code.match(/^`{3,}/gm) ?? []) size = Math.max(size, run.length + 1);
      const fence = '`'.repeat(size);
      return `\n\n${fence}${languageOf(el)}\n${code}\n${fence}\n\n`;
    },
  });

  // Added last so that it is checked first: clutter is dropped before any other rule sees it.
  service.addRule('clutter', {
    filter: (node) => looksLikeClutter(node),
    replacement: () => '',
  });

  // Icons that carry a label (role="img" with aria-label, as icon fonts do) are written as that label,
  // even when the icon itself is hidden from assistive technology.
  service.addRule('labelledIcon', {
    filter: (node) => isLabelledIcon(node),
    replacement: (_content, node) => (node as HTMLElement).getAttribute('aria-label')!.replace(/\s+/g, ' ').trim(),
  });

  return service;
}

/**
 * Converts an HTML fragment to GitHub-flavoured Markdown.
 * Pure: the same HTML, base URL and options always give the same Markdown.
 */
export function htmlToMarkdown(html: string, baseUrl: string, options: ConvertOptions): string {
  if (!html.trim()) return '';
  const markdown = createService(baseUrl, options).turndown(html);
  return tidy(stripMarkers(markdown));
}

/** Collapses runs of blank lines outside code fences and trims trailing spaces. */
function tidy(markdown: string): string {
  const out: string[] = [];
  let fence: string | null = null;
  let blank = 0;
  for (const raw of markdown.split('\n')) {
    const open = raw.match(/^\s*(`{3,})/);
    if (fence) {
      out.push(raw);
      if (open && open[1]!.length >= fence.length && raw.trim() === open[1]) fence = null;
      continue;
    }
    if (open) fence = open[1]!;
    // Dropped images and removed blocks can leave doubled spaces inside a line.
    const line = raw.replace(/[ \t\xa0]+$/, '').replace(/(\S) {2,}(?=\S)/g, '$1 ');
    if (line === '') {
      blank += 1;
      if (blank > 1) continue;
    } else {
      blank = 0;
    }
    out.push(line);
  }
  return out.join('\n').trim();
}

export interface PageMeta {
  title: string;
  url: string;
  /** Site name, or the host when the page does not give one. */
  site: string;
  /** ISO date, for example 2026-01-31. */
  date: string;
}

export const DEFAULT_TEMPLATE = '# {title}\n\nSource: [{site}]({url})';
export const OBSIDIAN_TEMPLATE =
  '---\ntitle: "{title}"\nsource: {url}\nsite: {site}\nclipped: {date}\n---\n\n# {title}';
export const TEMPLATE_LIMIT = 2000;

/** Fills {title} {url} {date} {site}. Unknown placeholders are left as written. */
export function renderTemplate(template: string, meta: PageMeta): string {
  const values: Record<string, string> = {
    title: meta.title.replace(/\s+/g, ' ').trim(),
    url: meta.url,
    date: meta.date,
    site: meta.site,
  };
  return template.replace(/\{(title|url|date|site)\}/g, (_match, key: string) => values[key] ?? '');
}

export interface DocumentOptions {
  includeHeader: boolean;
  /** Custom header template. Empty or missing means the default header. */
  template?: string;
}

/** Puts the header (if wanted) in front of the converted body. */
export function buildDocument(body: string, meta: PageMeta, options: DocumentOptions): string {
  const content = body.trim();
  if (!options.includeHeader) return content ? content + '\n' : '';
  const template = options.template?.trim() ? options.template : DEFAULT_TEMPLATE;
  const header = renderTemplate(template, meta).trim();
  return [header, withoutRepeatedTitle(content, header)].filter(Boolean).join('\n\n') + '\n';
}

/** When the header already has "# Title", the first top-level heading of the body is dropped if it says the same. */
function withoutRepeatedTitle(content: string, header: string): string {
  const first = content.match(/(^|\n)# (.+)(?:\n+|$)/);
  if (!first || first.index === undefined) return content;
  const same = header.split('\n').some((line) => line.startsWith('# ') && line.slice(2).trim().toLowerCase() === first[2]!.trim().toLowerCase());
  if (!same) return content;
  return (content.slice(0, first.index) + first[1] + content.slice(first.index + first[0].length)).trim();
}

export interface Stats {
  words: number;
  characters: number;
  /** Rough estimate: characters divided by four. */
  tokens: number;
}

export function countStats(text: string): Stats {
  const trimmed = text.trim();
  return {
    words: trimmed ? trimmed.split(/\s+/).length : 0,
    characters: trimmed.length,
    tokens: Math.ceil(trimmed.length / 4),
  };
}

/** A safe file name for the download, ending in .md. */
export function fileNameFor(title: string): string {
  const base = title
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 80)
    .trim();
  return `${base || 'page'}.md`;
}

/** Local calendar date as YYYY-MM-DD. */
export function isoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
