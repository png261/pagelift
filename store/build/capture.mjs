// Takes the popup captures used by the store images, the site and the video.
// Uses the development build (pnpm build:dev) loaded into headless Chromium. A temporary copy of the build
// gets access to all sites so that the demo pages can be served at a tidy address; the build itself is not changed.
//   node store/build/capture.mjs
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const out = join(root, 'store', 'captures');
mkdirSync(out, { recursive: true });

const work = realpathSync(mkdtempSync(join(tmpdir(), 'pagelift-capture-')));
const ext = join(work, 'ext');
cpSync(join(root, '.output', 'chrome-mv3-dev'), ext, { recursive: true });
const manifest = JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>'];
writeFileSync(join(ext, 'manifest.json'), JSON.stringify(manifest));

const chromeDir = join(homedir(), 'Library/Caches/ms-playwright');
const build = readdirSync(chromeDir).filter((n) => /^chromium-\d+$/.test(n)).sort().at(-1);
const appDir = join(chromeDir, build, 'chrome-mac-arm64');
const app = readdirSync(appDir).find((n) => n.endsWith('.app'));
const executablePath = join(appDir, app, 'Contents/MacOS', app.replace(/\.app$/, ''));
const id = [...createHash('sha256').update(ext).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');

const SITE = 'https://harbournotes.example';
const PAGES = { '/how-tides-work': 'how-tides-work.html', '/reading-a-compass': 'reading-a-compass.html', '/five-knots': 'five-knots.html' };
const context = await chromium.launchPersistentContext(join(work, 'profile'), {
  executablePath,
  headless: false,
  args: ['--headless=new', '--disable-extensions-except=' + ext, '--load-extension=' + ext],
  viewport: { width: 380, height: 640 },
  deviceScaleFactor: 3,
});
await context.grantPermissions(['clipboard-read', 'clipboard-write']);
await context.route(SITE + '/**', (route) => {
  const path = new URL(route.request().url()).pathname;
  if (path === '/images/tide-chart.svg') return route.fulfill({ contentType: 'image/svg+xml', body: readFileSync(join(here, 'pages', 'tide-chart.svg')) });
  if (PAGES[path]) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: readFileSync(join(here, 'pages', PAGES[path])) });
  return route.fulfill({ status: 404, body: 'not found' });
});

const text = {};
try {
  const tabs = {};
  for (const path of Object.keys(PAGES)) {
    tabs[path] = await context.newPage();
    await tabs[path].setViewportSize({ width: 1180, height: 760 });
    await tabs[path].goto(SITE + path);
  }
  const article = tabs['/how-tides-work'];
  await article.waitForTimeout(300);
  await article.screenshot({ path: join(out, 'page-article.png') });

  const popup = await context.newPage();
  await popup.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  const open = async (path = '/how-tides-work', extra = '') => {
    await popup.goto('chrome-extension://' + id + '/popup.html?tabUrl=' + encodeURIComponent(SITE + path) + extra);
    await popup.waitForFunction(() => document.getElementById('status').textContent !== '');
    await popup.waitForTimeout(250);
  };
  const shot = async (name) => {
    for (const scheme of ['light', 'dark']) {
      await popup.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await popup.waitForTimeout(80);
      await popup.locator('body').screenshot({ path: join(out, name + '-' + scheme + '.png') });
    }
    await popup.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  };
  const preview = () => popup.evaluate(() => document.getElementById('preview').textContent);

  await popup.goto('chrome-extension://' + id + '/popup.html');
  await popup.evaluate(async () => { await chrome.storage.sync.clear(); await chrome.storage.local.clear(); });

  // 1. main result
  await open();
  text.article = await preview();
  await shot('main');

  // 2. full page, images off
  await popup.locator('label[for="mode-full"]').click();
  await popup.waitForTimeout(300);
  text.full = await preview();
  await shot('full');
  await popup.locator('label[for="mode-article"]').click();
  await popup.locator('#include-images').evaluate((el) => el.click());
  await popup.locator('#include-header').evaluate((el) => el.click());
  await popup.waitForTimeout(300);
  text.plain = await preview();
  await shot('options');
  await popup.locator('#include-images').evaluate((el) => el.click());
  await popup.locator('#include-header').evaluate((el) => el.click());
  await popup.waitForTimeout(200);

  // 3. selection
  await article.evaluate(() => {
    const h2 = [...document.querySelectorAll('h2')][0];
    const range = document.createRange();
    range.setStartBefore(h2);
    range.setEndAfter(document.querySelector('article ul'));
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  });
  await open();
  text.selection = await preview();
  await shot('selection');
  await article.evaluate(() => getSelection().removeAllRanges());

  // 4. Pro, locked
  await open();
  await popup.locator('#nav').click();
  await popup.waitForTimeout(200);
  await shot('pro-locked');

  // 5. Pro, unlocked with the development key (the Pro screens are the same in the production build)
  await popup.locator('#license-key').fill('DEV-PRO');
  await popup.locator('#license-submit').click();
  await popup.locator('#pro-unlocked').waitFor({ state: 'visible' });
  await open('/reading-a-compass');
  await open('/five-knots');
  await open('/how-tides-work', '&batchNoPrompt=1');
  await popup.locator('#nav').click();
  await popup.locator('#batch-run').click();
  await popup.waitForFunction(() => document.getElementById('batch-status').textContent.trim() !== '' && !document.getElementById('batch-run').disabled, null, { timeout: 20000 });
  await popup.waitForTimeout(300);
  text.batchStatus = await popup.locator('#batch-status').innerText();
  await shot('pro-batch');
  await popup.locator('label[for="tab-history"]').click();
  await popup.locator('#history-list li').first().waitFor();
  await shot('pro-history');
  await popup.locator('label[for="tab-template"]').click();
  await popup.locator('#template-obsidian').click();
  await popup.waitForTimeout(300);
  await shot('pro-template');
  await popup.locator('#nav').click();
  await popup.waitForTimeout(300);
  text.obsidian = await preview();
  await shot('main-template');

  writeFileSync(join(out, 'text.json'), JSON.stringify(text, null, 2));
  console.log(Object.keys(text).join(', '));
} finally {
  await context.close();
  rmSync(work, { recursive: true, force: true });
}
