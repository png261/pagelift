import { Readability } from '@mozilla/readability';
import type { Snapshot } from './capture';
import { htmlToMarkdown, isAdLike } from './markdown';
import { cleanUrl, hostOf } from './url';

export type ClipMode = 'article' | 'selection' | 'full';

export interface ClipOptions {
  mode: ClipMode;
  includeImages: boolean;
  /** Turns an HTML string into a detached document. DOMParser in the browser. */
  parse: (html: string) => Document;
}

export interface ClipResult {
  title: string;
  /** Page address with tracking parameters removed. */
  url: string;
  site: string;
  /** Markdown body, without the header. Empty when nothing could be extracted. */
  body: string;
  /** True when Article was asked for but no article was found, so the whole body was used. */
  fellBack: boolean;
}

interface Article {
  title: string;
  siteName: string;
  content: string;
}

/** Finds the main article. Works on (and changes) the document it is given, so pass a copy. */
export function extractArticle(doc: Document): Article | null {
  try {
    // Readability unwraps simple containers and would lose the class names that mark adverts.
    for (const el of [...doc.querySelectorAll('[class], [id]')]) {
      if (el.isConnected !== false && isAdLike(el)) el.remove();
    }
    // Readability also deletes whatever is aria-hidden, which is how icon fonts mark a tick or a cross.
    // When such an icon has a label, the label is kept as text.
    for (const icon of [...doc.querySelectorAll('[role="img"][aria-label][aria-hidden="true"]')]) {
      const label = (icon.getAttribute('aria-label') ?? '').trim();
      if (label && icon.nodeName.toUpperCase() !== 'IMG') icon.replaceWith(doc.createTextNode(label));
    }
    // Readability deletes every button, but a button inside a table cell usually wraps the cell's value.
    for (const button of [...doc.querySelectorAll('td button, th button')]) {
      button.replaceWith(...Array.from(button.childNodes));
    }
    // Classes are kept because code blocks carry their language there.
    const article = new Readability(doc, { keepClasses: true }).parse();
    if (!article?.content || !(article.textContent ?? '').trim()) return null;
    return { title: article.title ?? '', siteName: article.siteName ?? '', content: article.content };
  } catch {
    return null;
  }
}

/**
 * Collapses whitespace and drops a trailing " | Site" or " - Site" segment when it names the site:
 * the site name itself, its first words ("MDN" for "MDN Web Docs"), or a label of the host
 * ("Wikipedia" for en.wikipedia.org).
 */
export function tidyTitle(title: string, site: string, url = ''): string {
  let text = title.replace(/\s+/g, ' ').trim();
  const name = site.toLowerCase();
  const hostLabels = hostOf(url).replace(/:\d+$/, '').split('.').slice(0, -1);
  const namesSite = (part: string) => {
    const segment = part.toLowerCase();
    return (
      (name !== '' && (segment === name || name.startsWith(segment + ' ') || segment.startsWith(name + ' '))) ||
      hostLabels.includes(segment.replace(/\s+/g, ''))
    );
  };
  const trailing = text.match(/^(.*\S)\s+[|\-–—·:]\s+(.+)$/);
  if (trailing && namesSite(trailing[2]!)) text = trailing[1]!;
  // Some sites put their name first: "GitHub - owner/project: description".
  const leading = text.match(/^(.+?)\s+[|\-–—·]\s+(\S.*)$/);
  if (leading && namesSite(leading[1]!)) return leading[2]!;
  return text;
}

/**
 * The best title for a clip: the page's main heading when the document title starts with it
 * ("Clipboard API - Web APIs | MDN" has the heading "Clipboard API"), otherwise the article title
 * found by Readability, otherwise the document title. A trailing site name is removed either way.
 */
export function pickTitle(documentTitle: string, heading: string, articleTitle: string, site: string, url: string): string {
  const page = documentTitle.replace(/\s+/g, ' ').trim();
  const main = heading.replace(/\s+/g, ' ').trim();
  if (main && main.length < page.length && page.toLowerCase().startsWith(main.toLowerCase())) {
    const next = page.slice(main.length).trimStart()[0] ?? '';
    if ('|-–—·:'.includes(next)) return main;
  }
  if (main && main.toLowerCase() === page.toLowerCase()) return main;
  return tidyTitle(articleTitle, site, url) || tidyTitle(page, site, url);
}

function mainHeading(doc: Document): string {
  try {
    return doc.querySelector('h1')?.textContent ?? '';
  } catch {
    return '';
  }
}

function withBase(doc: Document, baseUrl: string): Document {
  try {
    if (doc.head && !doc.querySelector('base[href]')) {
      const base = doc.createElement('base');
      base.setAttribute('href', baseUrl);
      doc.head.prepend(base);
    }
  } catch {
    // Relative addresses are resolved again during conversion, so this is only a hint for Readability.
  }
  return doc;
}

/** Snapshot of a page in, Markdown body and page details out. */
export function clip(snapshot: Snapshot, options: ClipOptions): ClipResult {
  const convert = (html: string) => htmlToMarkdown(html, snapshot.baseUrl, { includeImages: options.includeImages });
  const parsed = options.parse(snapshot.html);
  const heading = mainHeading(parsed);
  const site = snapshot.siteName || hostOf(snapshot.url);
  const result: ClipResult = {
    title: pickTitle(snapshot.title, heading, '', site, snapshot.url),
    url: cleanUrl(snapshot.url),
    site,
    body: '',
    fellBack: false,
  };

  if (options.mode === 'selection') {
    result.body = convert(snapshot.selectionHtml);
    return result;
  }

  if (options.mode === 'article') {
    const article = extractArticle(withBase(parsed, snapshot.baseUrl));
    const body = article ? convert(article.content) : '';
    if (article && body) {
      result.body = body;
      result.site = snapshot.siteName || article.siteName || result.site;
      result.title = pickTitle(snapshot.title, heading, article.title, result.site, snapshot.url) || result.title;
      return result;
    }
    result.fellBack = true;
  }

  // Readability changes the document it reads, so the full page is taken from a fresh copy.
  const doc = options.parse(snapshot.html);
  result.body = convert(doc.body ? doc.body.innerHTML : '');
  if (!result.title) result.title = result.site || result.url;
  return result;
}

/** Builds a snapshot from raw HTML. Used by tests and by the development-only fixture path. */
export function snapshotFromHtml(html: string, url: string, parse: (html: string) => Document, selectionHtml = ''): Snapshot {
  const doc = parse(html);
  return {
    url,
    baseUrl: doc.querySelector('base[href]')?.getAttribute('href') || url,
    title: doc.querySelector('title')?.textContent ?? '',
    siteName: doc.querySelector('meta[property="og:site_name"]')?.getAttribute('content') ?? '',
    html,
    selectionHtml,
  };
}
