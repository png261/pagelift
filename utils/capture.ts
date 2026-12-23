/** What the injected script hands back to the popup. Plain data only. */
export interface Snapshot {
  url: string;
  /** Base for relative links: the page address unless the page sets a <base>. */
  baseUrl: string;
  title: string;
  siteName: string;
  /** The page, without scripts, styles and elements that are not displayed. */
  html: string;
  /** HTML of the current selection, or '' when nothing is selected. */
  selectionHtml: string;
}

/**
 * Runs inside the page through scripting.executeScript. It must be self-contained:
 * the browser serialises this function, so it cannot use anything from the outer scope.
 * It only reads the page. The page itself is never changed: a copy is built in a separate, inert document.
 *
 * The copy follows what the reader sees: open shadow roots are flattened into ordinary elements
 * (many documentation sites keep their code examples in web components), slots are replaced by the
 * content assigned to them, and scripts, styles and elements that are not displayed are left out.
 */
export function capturePage(): Snapshot {
  const inert = document.implementation.createHTMLDocument('');
  // Asking for computed style is the costly part, so very large pages are not checked to the end.
  let styleChecks = 20000;

  const copy = (node: Node, inBody: boolean): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) return inert.createTextNode(node.nodeValue ?? '');
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (tag === 'STYLE' || tag === 'IFRAME') return null;
    if (tag === 'SCRIPT' && el.getAttribute('type') !== 'application/ld+json') return null;
    if (tag === 'LINK' && (el.getAttribute('rel') ?? '').toLowerCase().includes('stylesheet')) return null;
    if (inBody && styleChecks > 0) {
      styleChecks -= 1;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return null;
    }

    let children: Iterable<Node> = el.shadowRoot ? el.shadowRoot.childNodes : el.childNodes;
    let out: Element | DocumentFragment;
    if (tag === 'SLOT') {
      const assigned = (el as HTMLSlotElement).assignedNodes({ flatten: true });
      if (assigned.length > 0) children = assigned;
      out = inert.createDocumentFragment();
    } else {
      out = inert.importNode(el, false);
    }
    const childrenInBody = inBody || tag === 'BODY';
    for (const child of Array.from(children)) {
      const copied = copy(child, childrenInBody);
      if (copied) out.appendChild(copied);
    }
    return out;
  };

  const clone = copy(document.documentElement, false) as HTMLElement;

  let selectionHtml = '';
  const selection = window.getSelection();
  if (selection && !selection.isCollapsed && selection.toString().trim() !== '') {
    const holder = document.createElement('div');
    for (let i = 0; i < selection.rangeCount; i++) {
      const range = selection.getRangeAt(i);
      const fragment = range.cloneContents();
      // Keep the meaning of a selection made inside a code block or a list.
      const start = range.commonAncestorContainer;
      const parent = (start.nodeType === 1 ? (start as Element) : start.parentElement)?.closest('pre, ul, ol');
      if (parent) {
        const wrapper = parent.cloneNode(false) as Element;
        wrapper.append(fragment);
        holder.append(wrapper);
      } else {
        holder.append(fragment);
      }
    }
    selectionHtml = holder.innerHTML;
  }

  const meta = (selector: string) => document.querySelector(selector)?.getAttribute('content')?.trim() ?? '';
  return {
    url: location.href,
    baseUrl: document.baseURI || location.href,
    title: document.title,
    siteName: meta('meta[property="og:site_name"]') || meta('meta[name="application-name"]'),
    html: clone.outerHTML,
    selectionHtml,
  };
}
