import './style.css';
import { combineDocuments, uniqueFileNames } from '@/utils/batch';
import { capturePage, type Snapshot } from '@/utils/capture';
import { clip, snapshotFromHtml, type ClipMode, type ClipResult } from '@/utils/clip';
import { clearHistory, loadHistory, saveToHistory, type HistoryEntry } from '@/utils/history';
import {
  DEFAULT_TEMPLATE,
  OBSIDIAN_TEMPLATE,
  buildDocument,
  countStats,
  fileNameFor,
  isoDate,
  type PageMeta,
} from '@/utils/markdown';
import { activateLicense, deactivate, getProState, refreshLicense } from '@/utils/pro';
import { PRO_CONFIG } from '@/utils/pro-config';
import { hostOf } from '@/utils/url';

interface Settings {
  /** What to clip when nothing is selected. */
  mode: 'article' | 'full';
  includeHeader: boolean;
  includeImages: boolean;
  useTemplate: boolean;
  template: string;
  batchOutput: 'single' | 'files';
}
const DEFAULTS: Settings = {
  mode: 'article',
  includeHeader: true,
  includeImages: true,
  useTemplate: false,
  template: '',
  batchOutput: 'single',
};
const PREVIEW_LIMIT = 20000;
const TAB_TIMEOUT_MS = 8000;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const statusEl = $('status');
const cardEl = $('card');
const avatarEl = $('avatar');
const pageTitleEl = $('page-title');
const pageHostEl = $('page-host');
const wordsEl = $('stat-words');
const tokensEl = $('stat-tokens');
const previewEl = $('preview');
const messageEl = $('message');
const messageTitleEl = $('message-title');
const messageTextEl = $('message-text');
const headerEl = $<HTMLInputElement>('include-header');
const imagesEl = $<HTMLInputElement>('include-images');
const copyEl = $<HTMLButtonElement>('copy');
const downloadEl = $<HTMLButtonElement>('download');
const modeEls = [...document.querySelectorAll<HTMLInputElement>('input[name="mode"]')];

const viewClipEl = $('view-clip');
const viewProEl = $('view-pro');
const navEl = $<HTMLButtonElement>('nav');
const navLabelEl = $('nav-label');
const navBadgeEl = $('nav-badge');
const proStateEl = $('pro-state');
const proLockedEl = $('pro-locked');
const proUnlockedEl = $('pro-unlocked');
const upgradeLinkEl = $<HTMLAnchorElement>('upgrade-link');
const licenseFormEl = $<HTMLFormElement>('license-form');
const licenseKeyEl = $<HTMLInputElement>('license-key');
const licenseSubmitEl = $<HTMLButtonElement>('license-submit');
const licenseMessageEl = $('license-message');
const proMessageEl = $('pro-message');
const proTabEls = [...document.querySelectorAll<HTMLInputElement>('input[name="pro-tab"]')];
const batchOutputEls = [...document.querySelectorAll<HTMLInputElement>('input[name="batch-output"]')];
const batchRunEl = $<HTMLButtonElement>('batch-run');
const batchDownloadEl = $<HTMLButtonElement>('batch-download');
const batchStatusEl = $('batch-status');
const useTemplateEl = $<HTMLInputElement>('use-template');
const templateEl = $<HTMLTextAreaElement>('template');
const historyListEl = $('history-list');
const historyEmptyEl = $('history-empty');
const historyClearEl = $<HTMLButtonElement>('history-clear');

let settings: Settings = { ...DEFAULTS };
let pro = false;
let snapshot: Snapshot | null = null;
let mode: ClipMode = 'article';
let result: ClipResult | null = null;
let markdown = '';
let batchDocument = '';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const number = (n: number) => n.toLocaleString('en-US');

// ---------- Settings ----------

async function loadSettings(): Promise<Settings> {
  try {
    const stored = await browser.storage.sync.get(DEFAULTS as unknown as Record<string, unknown>);
    return { ...DEFAULTS, ...(stored as Partial<Settings>) };
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettings(patch: Partial<Settings>) {
  settings = { ...settings, ...patch };
  browser.storage.sync.set(patch).catch(() => {});
}

// ---------- Reading the page ----------

async function inject(tabId: number): Promise<Snapshot> {
  const [frame] = await browser.scripting.executeScript({ target: { tabId }, func: capturePage });
  const value = frame?.result as Snapshot | undefined;
  if (!value || typeof value.html !== 'string') throw new Error('The page returned nothing');
  return value;
}

async function getSnapshot(): Promise<Snapshot> {
  if (import.meta.env.DEV) {
    // Development builds only: lets the popup be opened as a normal tab by the end-to-end tests.
    const params = new URLSearchParams(location.search);
    const fixtureUrl = params.get('fixtureUrl');
    if (fixtureUrl) {
      const html = await (await fetch(fixtureUrl)).text();
      return snapshotFromHtml(html, fixtureUrl, parse, params.get('selectionHtml') ?? '');
    }
    const tabUrl = params.get('tabUrl');
    if (tabUrl) {
      const tab = (await browser.tabs.query({})).find((t) => t.url === tabUrl);
      if (tab?.id === undefined) throw new Error('No tab with that address');
      return inject(tab.id);
    }
  }
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) throw new Error('No active tab');
  return inject(tab.id);
}

// ---------- Building the Markdown ----------

function activeTemplate(): string {
  return pro && settings.useTemplate ? settings.template : '';
}

function metaOf(clipped: ClipResult): PageMeta {
  return { title: clipped.title, url: clipped.url, site: clipped.site, date: isoDate(new Date()) };
}

function compute() {
  if (!snapshot) return;
  result = clip(snapshot, { mode, includeImages: settings.includeImages, parse });
  markdown = result.body
    ? buildDocument(result.body, metaOf(result), { includeHeader: settings.includeHeader, template: activeTemplate() })
    : '';
}

// ---------- Clipboard and download ----------

function legacyCopy(text: string): boolean {
  const onCopy = (e: ClipboardEvent) => {
    e.clipboardData?.setData('text/plain', text);
    e.preventDefault();
  };
  document.addEventListener('copy', onCopy);
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.removeEventListener('copy', onCopy);
  }
}

async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return legacyCopy(text);
  }
}

function downloadFile(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function setStatus(text: string, kind: 'ok' | 'idle' | 'error' = 'idle') {
  statusEl.textContent = text;
  statusEl.dataset.kind = kind;
  if (kind === 'ok') {
    // Restart the confirmation animation on every successful copy.
    for (const el of [statusEl, cardEl]) {
      el.classList.remove('flash');
      void el.offsetWidth;
      el.classList.add('flash');
    }
  }
}

/** Copies the current Markdown. `quiet` is for the automatic copy on open, which the browser may refuse. */
async function copy(quiet = false): Promise<boolean> {
  if (!markdown || !result) {
    setStatus(snapshot ? 'Nothing to copy' : 'Unavailable', snapshot ? 'idle' : 'error');
    return false;
  }
  const ok = await writeClipboard(markdown);
  if (ok) {
    setStatus('Copied', 'ok');
    if (pro) {
      const entry: HistoryEntry = {
        title: result.title,
        url: result.url,
        site: result.site,
        markdown,
        words: countStats(markdown).words,
        savedAt: Date.now(),
      };
      void saveToHistory(entry).then(renderHistory);
    }
  } else if (quiet) {
    setStatus('Ready to copy');
  } else {
    setStatus('Copy failed', 'error');
  }
  return ok;
}

// ---------- Clip view ----------

function showMessage(title: string, text: string) {
  messageTitleEl.textContent = title;
  messageTextEl.textContent = text;
  messageEl.hidden = false;
}

function render() {
  const hasSelection = Boolean(snapshot?.selectionHtml);
  for (const el of modeEls) {
    el.checked = el.value === mode;
    el.disabled = !snapshot || (el.value === 'selection' && !hasSelection);
  }
  headerEl.checked = settings.includeHeader;
  imagesEl.checked = settings.includeImages;
  headerEl.disabled = imagesEl.disabled = !snapshot;
  copyEl.disabled = downloadEl.disabled = !markdown;
  if (!snapshot || !result) return;

  pageTitleEl.textContent = result.title || result.site || result.url;
  pageHostEl.textContent = result.site;
  avatarEl.textContent = ((hostOf(result.url) || result.site)[0] ?? '?').toUpperCase();

  const stats = countStats(markdown);
  wordsEl.textContent = number(stats.words);
  tokensEl.textContent = number(stats.tokens);
  previewEl.textContent =
    markdown.length > PREVIEW_LIMIT
      ? markdown.slice(0, PREVIEW_LIMIT) + '\n\n[Preview shortened. The full text is copied.]'
      : markdown;
  previewEl.scrollTop = 0;
  previewEl.hidden = !markdown;

  messageEl.hidden = true;
  if (!markdown) {
    if (mode === 'full') showMessage('Nothing to clip here', 'This page has no readable text.');
    else showMessage('Nothing to clip here', 'Try "Full page" to take everything on the page.');
  } else if (result.fellBack) {
    showMessage('No article found', 'The whole page was used instead.');
  }
}

function showUnavailable() {
  cardEl.classList.add('unavailable');
  showMessage(
    'PageLift cannot read this page',
    'Chrome keeps extensions out of its own pages, the Web Store and the PDF viewer. Open a normal web page and try again.',
  );
  setStatus('Unavailable', 'error');
  render();
}

function update() {
  compute();
  render();
  void copy();
}

for (const el of modeEls) {
  el.addEventListener('change', () => {
    if (!el.checked) return;
    mode = el.value as ClipMode;
    if (mode !== 'selection') saveSettings({ mode });
    update();
  });
}
headerEl.addEventListener('change', () => {
  saveSettings({ includeHeader: headerEl.checked });
  update();
});
imagesEl.addEventListener('change', () => {
  saveSettings({ includeImages: imagesEl.checked });
  update();
});
copyEl.addEventListener('click', () => void copy());
downloadEl.addEventListener('click', () => {
  if (markdown && result) downloadFile(fileNameFor(result.title), markdown);
});

// ---------- Pro view ----------

function showView(name: 'clip' | 'pro') {
  const isPro = name === 'pro';
  viewClipEl.hidden = isPro;
  viewProEl.hidden = !isPro;
  navEl.setAttribute('aria-expanded', String(isPro));
  navLabelEl.textContent = isPro ? 'Back' : 'More';
  navBadgeEl.hidden = isPro;
  if (isPro) void renderHistory();
}
navEl.addEventListener('click', () => showView(viewProEl.hidden ? 'pro' : 'clip'));

function renderPro() {
  proLockedEl.hidden = pro;
  proUnlockedEl.hidden = !pro;
  proStateEl.textContent = pro ? 'Active' : 'Locked';
  proStateEl.dataset.kind = pro ? 'active' : 'locked';
  if (pro) {
    for (const el of batchOutputEls) el.checked = el.value === settings.batchOutput;
    useTemplateEl.checked = settings.useTemplate;
    templateEl.value = settings.template || DEFAULT_TEMPLATE;
    showProTab(proTabEls.find((el) => el.checked)?.value ?? 'batch');
    return;
  }
  proMessageEl.hidden = true;
  upgradeLinkEl.href = PRO_CONFIG.checkoutUrl;
  upgradeLinkEl.textContent = `Get Pro · ${PRO_CONFIG.priceLabel}`;
}

function setLicenseMessage(text: string, kind: 'error' | 'info' = 'error') {
  licenseMessageEl.textContent = text;
  licenseMessageEl.dataset.kind = kind;
  licenseMessageEl.hidden = text === '';
}

const LICENSE_ERRORS: Record<string, string> = {
  empty: 'Enter your licence key.',
  invalid: 'That key is not valid. Check it and try again.',
  network: 'Could not reach the licence server. Check your connection and try again.',
};

/** Applies a new Pro state to everything that depends on it. */
function setPro(next: boolean) {
  pro = next;
  renderPro();
  compute();
  render();
}

licenseFormEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (licenseSubmitEl.disabled) return;
  setLicenseMessage('');
  licenseSubmitEl.disabled = true;
  licenseSubmitEl.textContent = 'Checking…';
  const outcome = await activateLicense(licenseKeyEl.value).catch(() => ({ ok: false, error: 'network' }));
  licenseSubmitEl.disabled = false;
  licenseSubmitEl.textContent = 'Activate';
  if (!outcome.ok) {
    setLicenseMessage(LICENSE_ERRORS[outcome.error ?? ''] ?? LICENSE_ERRORS.network!);
    return;
  }
  licenseKeyEl.value = '';
  setPro(true);
  proMessageEl.textContent = 'Pro is activated on this browser. Thank you.';
  proMessageEl.hidden = false;
});

for (const button of document.querySelectorAll<HTMLButtonElement>('.feature')) {
  button.addEventListener('click', () => {
    setLicenseMessage('This is a Pro feature. Get Pro, then enter your key here.', 'info');
    upgradeLinkEl.focus();
  });
}

$('deactivate').addEventListener('click', async () => {
  await deactivate().catch(() => {});
  setPro(false);
  setLicenseMessage('The licence was removed from this browser.', 'info');
});

function showProTab(name: string) {
  for (const id of ['batch', 'template', 'history']) $(`panel-${id}`).hidden = id !== name;
  if (name === 'history') void renderHistory();
}
for (const el of proTabEls) el.addEventListener('change', () => el.checked && showProTab(el.value));

// ----- Pro: all tabs -----

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out')), ms);
    promise.then(
      (value) => (clearTimeout(timer), resolve(value)),
      (error) => (clearTimeout(timer), reject(error)),
    );
  });
}

async function askForAllTabs(): Promise<boolean> {
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('batchNoPrompt')) {
    // Development builds only: the permission prompt cannot be answered in a headless test run.
    return true;
  }
  try {
    // Must be the first thing the click does: Chrome only shows the prompt during a user gesture.
    return await browser.permissions.request({ origins: ['<all_urls>'] });
  } catch {
    return false;
  }
}

for (const el of batchOutputEls) {
  el.addEventListener('change', () => el.checked && saveSettings({ batchOutput: el.value as Settings['batchOutput'] }));
}

batchRunEl.addEventListener('click', async () => {
  if (!pro) return;
  const granted = await askForAllTabs();
  if (!granted) {
    batchStatusEl.textContent = 'Access to the open pages was not given, so nothing was clipped.';
    return;
  }
  batchRunEl.disabled = true;
  batchDownloadEl.disabled = true;
  batchDocument = '';
  batchStatusEl.textContent = 'Reading tabs…';

  const tabs = await browser.tabs.query({ currentWindow: true });
  const clipped: { title: string; markdown: string }[] = [];
  let skipped = 0;
  for (const tab of tabs) {
    try {
      if (tab.id === undefined) throw new Error('No tab id');
      const page = await withTimeout(inject(tab.id), TAB_TIMEOUT_MS);
      const one = clip(page, { mode: 'article', includeImages: settings.includeImages, parse });
      if (!one.body) throw new Error('Empty page');
      // Every page keeps its header in a batch, so that the pages can be told apart.
      const text = buildDocument(one.body, metaOf(one), { includeHeader: true, template: activeTemplate() });
      clipped.push({ title: one.title, markdown: text });
    } catch {
      skipped += 1;
    }
    batchStatusEl.textContent = `Reading tabs… ${clipped.length + skipped} of ${tabs.length}`;
  }
  batchRunEl.disabled = false;

  const summary =
    `Clipped ${clipped.length} of ${tabs.length} ${tabs.length === 1 ? 'tab' : 'tabs'}.` +
    (skipped ? ` ${skipped} could not be read.` : '');
  if (clipped.length === 0) {
    batchStatusEl.textContent = `No tab could be clipped. ${skipped} could not be read.`;
    return;
  }
  if (settings.batchOutput === 'files') {
    const names = uniqueFileNames(clipped.map((c) => c.title));
    clipped.forEach((c, i) => setTimeout(() => downloadFile(names[i]!, c.markdown), i * 250));
    batchStatusEl.textContent = `${summary} Downloading ${clipped.length} ${clipped.length === 1 ? 'file' : 'files'}.`;
    return;
  }
  batchDocument = combineDocuments(clipped.map((c) => c.markdown));
  batchDownloadEl.disabled = false;
  const copied = await writeClipboard(batchDocument);
  if (copied) setStatus('Copied', 'ok');
  batchStatusEl.textContent = `${summary} ${copied ? 'Copied as one document.' : 'Use Download to save the document.'}`;
});

batchDownloadEl.addEventListener('click', () => {
  if (batchDocument) downloadFile(`PageLift ${isoDate(new Date())}.md`, batchDocument);
});

// ----- Pro: template -----

let templateTimer: ReturnType<typeof setTimeout> | undefined;
function templateChanged() {
  clearTimeout(templateTimer);
  templateTimer = setTimeout(() => {
    saveSettings({ template: templateEl.value === DEFAULT_TEMPLATE ? '' : templateEl.value });
    compute();
    render();
  }, 250);
}
templateEl.addEventListener('input', templateChanged);
useTemplateEl.addEventListener('change', () => {
  saveSettings({ useTemplate: useTemplateEl.checked });
  compute();
  render();
});
$('template-obsidian').addEventListener('click', () => {
  templateEl.value = OBSIDIAN_TEMPLATE;
  useTemplateEl.checked = true;
  saveSettings({ useTemplate: true });
  templateChanged();
});
$('template-reset').addEventListener('click', () => {
  templateEl.value = DEFAULT_TEMPLATE;
  templateChanged();
});

// ----- Pro: history -----

function formatWhen(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

async function renderHistory() {
  if (!pro) return;
  const list = await loadHistory();
  historyListEl.replaceChildren(
    ...list.map((entry) => {
      const item = document.createElement('li');
      const text = document.createElement('div');
      text.className = 'page-text';
      const title = document.createElement('div');
      title.className = 'page-title';
      title.textContent = entry.title || entry.url;
      const details = document.createElement('div');
      details.className = 'page-host';
      details.textContent = [entry.site, formatWhen(entry.savedAt), `${number(entry.words)} words`]
        .filter(Boolean)
        .join(' · ');
      text.append(title, details);
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Copy';
      button.setAttribute('aria-label', `Copy again: ${entry.title || entry.url}`);
      button.addEventListener('click', async () => {
        if (await writeClipboard(entry.markdown)) setStatus('Copied', 'ok');
        else setStatus('Copy failed', 'error');
      });
      item.append(text, button);
      return item;
    }),
  );
  historyEmptyEl.hidden = list.length > 0;
  historyClearEl.disabled = list.length === 0;
}

historyClearEl.addEventListener('click', async () => {
  await clearHistory().catch(() => {});
  void renderHistory();
});

// ---------- Start ----------

async function init() {
  const [loaded, proState, page] = await Promise.all([
    loadSettings(),
    getProState(),
    getSnapshot().catch(() => null),
  ]);
  settings = loaded;
  pro = proState.pro;
  snapshot = page;
  if (import.meta.env.DEV) {
    // Development builds only: lets a test read exactly what the page handed over.
    (globalThis as unknown as { pageliftSnapshot: Snapshot | null }).pageliftSnapshot = snapshot;
  }
  renderPro();

  // Confirm a stored licence in the background (at most once a day). The first render does not wait for it.
  void refreshLicense()
    .then((state) => {
      if (state.pro !== pro) setPro(state.pro);
    })
    .catch(() => {});

  if (!snapshot) {
    showUnavailable();
    return;
  }
  mode = snapshot.selectionHtml ? 'selection' : settings.mode;
  compute();
  render();

  if (!markdown) {
    setStatus('Nothing to copy');
  } else if (!(await copy(true))) {
    // The browser refuses clipboard writes until the popup has focus, so try once more when it arrives.
    window.addEventListener('focus', () => void copy(true), { once: true });
  }
}

void init();
