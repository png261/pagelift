// End-to-end checks in headless Chromium. Run with: pnpm build && pnpm build:dev && pnpm e2e
// Nothing here needs a visible window. The clipboard text is saved first and put back at the end.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const devExt = join(root, '.output/chrome-mv3-dev');
const prodExt = join(root, '.output/chrome-mv3');
const shots = join(root, 'store/raw');
const chromeApp = join(homedir(), 'Library/Caches/ms-playwright/chromium-1259/chrome-mac-arm64');
const appName = readdirSync(chromeApp).find((n) => n.endsWith('.app'));
const executablePath = join(chromeApp, appName, 'Contents/MacOS', appName.replace(/\.app$/, ''));

const extensionId = (path) =>
  [...createHash('sha256').update(path).digest('hex').slice(0, 32)]
    .map((c) => String.fromCharCode(97 + parseInt(c, 16)))
    .join('');

let passed = 0;
const failures = [];
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log('  ok   ' + name);
  } catch (error) {
    failures.push(name);
    console.log('  FAIL ' + name + '\n       ' + String(error?.message ?? error).split('\n').join('\n       '));
  }
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}
const includes = (text, part) => assert(text.includes(part), `expected to find ${JSON.stringify(part)} in:\n${text.slice(0, 600)}`);
const excludes = (text, part) => assert(!text.includes(part), `did not expect ${JSON.stringify(part)}`);

// ---------- Fixture server ----------
const server = createServer((req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname.replace(/^\//, '');
  try {
    const body = readFileSync(join(root, 'e2e/fixtures', name));
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});
await new Promise((done) => server.listen(0, 'localhost', done));
const origin = `http://localhost:${server.address().port}`;

async function launch(extensionPath) {
  const profile = mkdtempSync(join(tmpdir(), 'pagelift-e2e-'));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath,
    headless: false,
    args: ['--headless=new', `--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    viewport: { width: 380, height: 640 },
    deviceScaleFactor: 2,
    acceptDownloads: true,
  });
  return { context, profile, base: `chrome-extension://${extensionId(extensionPath)}/popup.html` };
}

// Headless Chromium keeps its own clipboard, so the checks read it back through the page.
// The system clipboard is still saved and restored, in case a future Chromium writes to it.
const savedClipboard = execFileSync('pbpaste', { encoding: 'utf8' });
let clipboardPage;
const clipboard = () => clipboardPage.evaluate(() => navigator.clipboard.readText());
const setClipboard = (text) => clipboardPage.evaluate((t) => navigator.clipboard.writeText(t), text);

async function shot(page, name) {
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.locator('body').screenshot({ path: join(shots, `${name}-${scheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
}

// ---------- Licence server (Polar) stand-in ----------
// Requests to the real server are answered here, so the tests need neither the network nor a real key.
const POLAR = 'https://api.polar.sh/**';
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, OPTIONS' };
/** mode: 'granted' | 'revoked' | 'notfound' | 'offline' | 'error'. Returns the list of requests seen. */
async function fakePolar(context, getMode) {
  const seen = [];
  await context.unroute(POLAR).catch(() => {});
  await context.route(POLAR, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    seen.push({ url: request.url(), method: request.method(), headers: request.headers(), body: request.postDataJSON() });
    const mode = getMode();
    if (mode === 'offline') return route.abort('internetdisconnected');
    const reply = (status, body) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (mode === 'granted') return reply(200, { id: 'test', status: 'granted', key: seen.at(-1).body?.key });
    if (mode === 'revoked') return reply(200, { id: 'test', status: 'revoked' });
    if (mode === 'error') return reply(503, { error: 'ServiceUnavailable' });
    return reply(404, { error: 'ResourceNotFound', detail: 'Not found' });
  });
  return seen;
}
const popupHeight = (page) => page.evaluate(() => Math.ceil(document.body.getBoundingClientRect().height));

mkdirSync(shots, { recursive: true });
const profiles = [];
try {
  // =====================================================================
  console.log('\nDevelopment build');
  const dev = await launch(devExt);
  profiles.push(dev.profile);
  const { context } = dev;
  const articleUrl = origin + '/article.html';
  const popupFor = (query) => dev.base + '?' + new URLSearchParams(query).toString();

  const article = await context.newPage();
  await article.goto(articleUrl);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const popup = await context.newPage();
  clipboardPage = popup;
  await popup.emulateMedia({ reducedMotion: 'reduce' });
  const preview = () => popup.locator('#preview').innerText();
  const status = () => popup.locator('#status').innerText();
  const open = async (query) => {
    await popup.goto(popupFor(query));
    await popup.waitForFunction(() => document.getElementById('status').textContent !== '');
  };

  let realMarkdown = '';
  await check('real injection: article is extracted, cleaned and shown', async () => {
    await open({ tabUrl: articleUrl });
    realMarkdown = await preview();
    assert(realMarkdown.startsWith('# How Tides Work\n'), 'title without the site suffix');
    includes(realMarkdown, `Source: [Harbour Notes](${articleUrl})`);
    includes(realMarkdown, '## Spring and neap tides');
    includes(realMarkdown, `[tide tables guide](${origin}/guides/tide-tables?page=2)`);
    includes(realMarkdown, '[orbit of the Moon](https://example.org/moon)');
    includes(realMarkdown, `![Tide chart for one week](${origin}/images/tide-chart.png)`);
    includes(realMarkdown, '```python\ndef tidal_range(heights):\n    return max(heights) - min(heights)\n```');
    includes(realMarkdown, '- Spring tides\n  - New moon\n  - Full moon\n- Neap tides');
    includes(realMarkdown, '| Phase | Range |');
    includes(realMarkdown, '> Time and tide wait for no one.');
    for (const bad of ['utm_', 'fbclid', 'NAV-SHOULD-NOT-APPEAR', 'AD-SHOULD-NOT-APPEAR', 'HIDDEN-SHOULD-NOT-APPEAR', 'SCRIPT-SHOULD-NOT-APPEAR']) {
      excludes(realMarkdown, bad);
    }
  });
  await check('card shows title, site and stats', async () => {
    includes(await popup.locator('#page-title').innerText(), 'How Tides Work');
    assert((await popup.locator('#page-host').innerText()) === 'Harbour Notes', 'site name');
    const words = Number((await popup.locator('#stat-words').innerText()).replace(/,/g, ''));
    const tokens = Number((await popup.locator('#stat-tokens').innerText()).replace(/,/g, ''));
    assert(words > 200 && words < 400, 'words: ' + words);
    assert(tokens === Math.ceil(realMarkdown.trim().length / 4), `tokens ${tokens} vs ${realMarkdown.trim().length} chars`);
    includes(await popup.locator('.stats').innerText(), 'approx.');
  });
  await check('copied automatically on open (pill and clipboard)', async () => {
    assert((await status()) === 'Copied', 'status was ' + (await status()));
    assert((await clipboard()).trim() === realMarkdown.trim(), 'clipboard differs from preview');
  });
  await check('Selection is disabled when nothing is selected; Article is chosen', async () => {
    assert(await popup.locator('#mode-selection').isDisabled(), 'selection should be disabled');
    assert(await popup.locator('#mode-article').isChecked(), 'article should be checked');
  });
  await shot(popup, 'main');

  await check('Full page mode includes the footer and still drops clutter', async () => {
    await popup.locator('label[for="mode-full"]').click();
    const text = await preview();
    includes(text, 'a fixture page for tests');
    excludes(text, 'NAV-SHOULD-NOT-APPEAR');
    excludes(text, 'HIDDEN-SHOULD-NOT-APPEAR');
    assert((await clipboard()).trim() === text.trim(), 'clipboard follows the mode');
  });
  await check('switches: images off and header off change the Markdown', async () => {
    await popup.locator('label[for="mode-article"]').click();
    await popup.locator('#include-images').click();
    excludes(await preview(), '![');
    await popup.locator('#include-header').click();
    const text = await preview();
    excludes(text, 'Source: [');
    assert(text.startsWith('The sea rises'), 'starts with the body: ' + text.slice(0, 60));
  });
  await check('settings persist in storage.sync across opens', async () => {
    await popup.locator('label[for="mode-full"]').click();
    const stored = await popup.evaluate(() => chrome.storage.sync.get(null));
    assert(stored.includeImages === false && stored.includeHeader === false && stored.mode === 'full', JSON.stringify(stored));
    await open({ tabUrl: articleUrl });
    assert(!(await popup.locator('#include-images').isChecked()), 'images stays off');
    assert(!(await popup.locator('#include-header').isChecked()), 'header stays off');
    assert(await popup.locator('#mode-full').isChecked(), 'mode stays on Full page');
    // Back to the defaults for the rest of the run.
    await popup.locator('#include-images').click();
    await popup.locator('#include-header').click();
    await popup.locator('label[for="mode-article"]').click();
    assert((await preview()) === realMarkdown, 'back to the first result');
  });
  await check('Copy Markdown button copies again', async () => {
    await setClipboard('something else');
    await popup.locator('#copy').click();
    await popup.waitForFunction(() => document.getElementById('status').textContent === 'Copied');
    assert((await clipboard()).trim() === realMarkdown.trim(), 'clipboard after button');
  });
  await check('Download .md saves the same Markdown with a safe file name', async () => {
    const [download] = await Promise.all([popup.waitForEvent('download'), popup.locator('#download').click()]);
    assert(download.suggestedFilename() === 'How Tides Work.md', download.suggestedFilename());
    assert(readFileSync(await download.path(), 'utf8').trim() === realMarkdown.trim(), 'file content');
  });

  await check('real injection: a selection is converted on its own', async () => {
    await article.evaluate(() => {
      const range = document.createRange();
      range.selectNodeContents(document.querySelector('article p:nth-of-type(2)'));
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await open({ tabUrl: articleUrl });
    assert(await popup.locator('#mode-selection').isChecked(), 'selection mode chosen');
    assert(!(await popup.locator('#mode-selection').isDisabled()), 'selection enabled');
    const text = await preview();
    includes(text, `[tide tables guide](${origin}/guides/tide-tables?page=2)`);
    excludes(text, 'Spring and neap tides');
    excludes(text, 'The sea rises');
    await shot(popup, 'selection');
    await popup.locator('label[for="mode-article"]').click();
    assert((await preview()) === realMarkdown, 'article is still available');
    const stored = await popup.evaluate(() => chrome.storage.sync.get(null));
    assert(stored.mode === 'article', 'selection is not saved as the default mode');
    await article.evaluate(() => getSelection().removeAllRanges());
  });

  await check('real injection: open shadow roots are flattened (code in web components)', async () => {
    const shadow = await context.newPage();
    await shadow.goto(origin + '/shadow.html');
    await open({ tabUrl: origin + '/shadow.html' });
    const text = await preview();
    assert(text.startsWith('# Shadow Examples\n\nSource: [Component Docs]('), 'title from the main heading: ' + text.slice(0, 80));
    includes(text, '\n## Usage\n');
    includes(text, '```js\nconst shadow = host.shadowRoot;\nconsole.log(shadow.mode);\n```\n\nSlotted caption for the example.\n\nThat is all');
    for (const bad of ['SHADOW-STYLE-SHOULD-NOT-APPEAR', 'SHADOW-HIDDEN-SHOULD-NOT-APPEAR', 'Copy', '](#usage)', '<']) excludes(text, bad);
    assert((text.match(/# Shadow Examples/g) ?? []).length === 1, 'the title appears once');
    await popup.locator('label[for="mode-full"]').click();
    assert(((await preview()).match(/# Shadow Examples/g) ?? []).length === 1, 'Full page does not repeat the title');
    await popup.locator('label[for="mode-article"]').click();
    await shadow.close();
  });

  await check('DEV fixture path gives the same Markdown as the real injection', async () => {
    await open({ fixtureUrl: articleUrl });
    const text = await preview();
    assert(text === realMarkdown, 'fixture and injected results differ:\n' + text.slice(0, 400));
  });
  await check('DEV fixture path: selection HTML', async () => {
    await open({ fixtureUrl: articleUrl, selectionHtml: '<p>Just <a href="/x?utm_source=a">this</a></p>' });
    includes(await preview(), `Just [this](${origin}/x)`);
  });

  await check('empty page: hint to try Full page, nothing copied', async () => {
    const empty = await context.newPage();
    await empty.goto(origin + '/empty.html');
    await setClipboard('untouched');
    await open({ tabUrl: origin + '/empty.html' });
    includes(await popup.locator('#message').innerText(), 'Nothing to clip here');
    includes(await popup.locator('#message').innerText(), 'Full page');
    assert((await status()) === 'Nothing to copy', await status());
    assert(await popup.locator('#copy').isDisabled(), 'copy disabled');
    assert((await clipboard()) === 'untouched', 'clipboard must not change');
    await shot(popup, 'empty');
    await empty.close();
  });

  await check('page that cannot be injected: friendly message, controls disabled', async () => {
    // With no test parameters the popup-as-a-tab is itself the active tab, and Chrome refuses to inject into it.
    await popup.goto(dev.base);
    await popup.waitForFunction(() => document.getElementById('status').textContent !== '');
    assert((await status()) === 'Unavailable', await status());
    includes(await popup.locator('#message').innerText(), 'PageLift cannot read this page');
    assert(await popup.locator('#copy').isDisabled(), 'copy disabled');
    assert(await popup.locator('#mode-article').isDisabled(), 'modes disabled');
    await shot(popup, 'unavailable');
  });

  // ---------- Pro ----------
  const devPolar = await fakePolar(context, () => 'notfound');
  await check('Pro is locked by default, offers the checkout, and a wrong key is refused', async () => {
    await open({ tabUrl: articleUrl });
    await popup.locator('#nav').click();
    const link = popup.locator('#upgrade-link');
    assert((await link.innerText()) === 'Get Pro · $9 once', await link.innerText());
    assert((await link.getAttribute('href')) === 'https://buy.polar.sh/polar_cl_VjcDkquytBUkm3p2HcxXwIxyb6sj3sN6jSlk5485xrE', 'checkout link');
    assert((await link.getAttribute('target')) === '_blank' && (await link.getAttribute('rel')) === 'noopener', 'opens in a new tab with rel=noopener');
    includes(await popup.locator('#license-form').innerText(), 'checked with Polar, the payment provider');
    assert((await popup.locator('#pro-state').innerText()).toLowerCase() === 'locked', 'state tag');
    assert((await popup.locator('#pro-locked .pro-badge').count()) === 3, 'three Pro badges');
    assert(await popup.locator('#pro-unlocked').isHidden(), 'features hidden');
    await popup.locator('.feature').first().click();
    includes(await popup.locator('#license-message').innerText(), 'This is a Pro feature');
    await popup.locator('#license-key').fill('WRONG-KEY');
    await popup.locator('#license-submit').click();
    await popup.waitForFunction(() => document.getElementById('license-message').textContent.includes('not valid'));
    assert(await popup.locator('#pro-unlocked').isHidden(), 'still locked');
    assert(devPolar.length === 1 && devPolar[0].body.key === 'WRONG-KEY', 'one validation request');
    await popup.locator('#license-key').fill('');
  });
  await check('development key unlocks Pro in the development build, without a request', async () => {
    await popup.locator('#license-key').fill('DEV-PRO');
    await popup.locator('#license-submit').click();
    await popup.locator('#pro-unlocked').waitFor({ state: 'visible' });
    assert((await popup.locator('#pro-state').innerText()).toLowerCase() === 'active', 'state tag');
    includes(await popup.locator('#pro-message').innerText(), 'activated');
    await open({ tabUrl: articleUrl });
    await popup.waitForTimeout(400);
    await popup.locator('#nav').click();
    assert(await popup.locator('#pro-unlocked').isVisible(), 'still active after a reopen');
    assert(devPolar.length === 1, 'the development key is never sent: ' + devPolar.length);
  });

  await check('Pro batch: all tabs into one document', async () => {
    const second = await context.newPage();
    await second.goto(origin + '/second.html');
    await open({ tabUrl: articleUrl, batchNoPrompt: '1' });
    await popup.locator('#nav').click();
    await popup.locator('#batch-run').click();
    await popup.waitForFunction(() => document.getElementById('batch-status').textContent.startsWith('Clipped'));
    const line = await popup.locator('#batch-status').innerText();
    const total = context.pages().length;
    includes(line, `Clipped 2 of ${total} tabs.`);
    includes(line, 'Copied as one document.');
    const text = await clipboard();
    includes(text, '# How Tides Work');
    includes(text, '\n\n---\n\n# Reading a Compass');
    includes(text, `[variation notes](${origin}/variation.html)`);
    await shot(popup, 'pro-batch');
    const [download] = await Promise.all([popup.waitForEvent('download'), popup.locator('#batch-download').click()]);
    assert(/^PageLift \d{4}-\d{2}-\d{2}\.md$/.test(download.suggestedFilename()), download.suggestedFilename());
    assert(readFileSync(await download.path(), 'utf8') === text, 'batch file equals clipboard');
  });
  await check('Pro batch: one file per tab', async () => {
    const names = [];
    const onDownload = (d) => names.push(d.suggestedFilename());
    popup.on('download', onDownload);
    await popup.locator('label[for="batch-files"]').click();
    await popup.locator('#batch-run').click();
    await popup.waitForFunction(() => document.getElementById('batch-status').textContent.includes('Downloading 2 files'));
    for (let i = 0; i < 40 && names.length < 2; i++) await popup.waitForTimeout(100);
    popup.off('download', onDownload);
    assert(names.length === 2 && names.includes('Reading a Compass.md'), JSON.stringify(names));
    await popup.locator('label[for="batch-single"]').click();
  });

  await check('Pro template: custom header with placeholders is used and persists', async () => {
    await popup.locator('label[for="tab-template"]').click();
    await popup.locator('#template-obsidian').click();
    await popup.waitForFunction(() => document.getElementById('preview').textContent.startsWith('---'));
    await shot(popup, 'pro-template');
    await popup.locator('#nav').click();
    const text = await preview();
    const today = await popup.evaluate(() => {
      const d = new Date();
      return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
    });
    includes(text, `---\ntitle: "How Tides Work"\n`);
    includes(text, `source: ${articleUrl}\nsite: Harbour Notes\nclipped: ${today}\n---`);
    await shot(popup, 'main-template');
    await open({ tabUrl: articleUrl });
    assert((await preview()).startsWith('---\ntitle:'), 'template survives a reopen');
    await popup.locator('#nav').click();
    await popup.locator('label[for="tab-template"]').click();
    await popup.locator('#template').fill('Clipped from {site} on {date}: {title}');
    await popup.waitForFunction(() => document.getElementById('preview').textContent.startsWith('Clipped from Harbour Notes on'));
    await popup.locator('#use-template').click();
    await popup.waitForFunction(() => document.getElementById('preview').textContent.startsWith('# How Tides Work'));
  });

  await check('Pro history: clips are listed, can be copied again and cleared', async () => {
    await open({ tabUrl: origin + '/second.html' });
    await open({ tabUrl: articleUrl });
    await popup.locator('#nav').click();
    await popup.locator('label[for="tab-history"]').click();
    await popup.locator('#history-list li').first().waitFor();
    const titles = await popup.locator('#history-list .page-title').allInnerTexts();
    assert(titles.length === 2, 'one entry per page: ' + JSON.stringify(titles));
    includes(titles[0], 'How Tides Work');
    includes(titles[1], 'Reading a Compass');
    const stored = await popup.evaluate(() => chrome.storage.local.get('history'));
    assert(stored.history.length === 2 && !(await popup.evaluate(() => chrome.storage.sync.get('history'))).history, 'history lives in storage.local only');
    await shot(popup, 'pro-history');
    await setClipboard('something else');
    await popup.locator('#history-list button').nth(1).click();
    await popup.waitForFunction(() => document.getElementById('status').textContent === 'Copied');
    includes(await clipboard(), '# Reading a Compass');
    await popup.locator('#history-clear').click();
    await popup.locator('#history-empty').waitFor({ state: 'visible' });
    assert((await popup.locator('#history-list li').count()) === 0, 'list is empty');
    assert(!(await popup.evaluate(() => chrome.storage.local.get('history'))).history, 'storage is empty');
  });

  await check('removing the licence locks Pro again and stops the template and history', async () => {
    await popup.locator('label[for="tab-template"]').click();
    await popup.locator('#use-template').click();
    await popup.locator('#deactivate').click();
    await popup.locator('#pro-locked').waitFor({ state: 'visible' });
    const stored = await popup.evaluate(() => chrome.storage.sync.get(null));
    assert(!('license' in stored), JSON.stringify(stored));
    includes(await popup.locator('#license-message').innerText(), 'removed');
    await open({ tabUrl: articleUrl });
    assert((await preview()).startsWith('# How Tides Work'), 'default header when locked');
    assert(!(await popup.evaluate(() => chrome.storage.local.get('history'))).history, 'no history when locked');
  });
  await context.close();

  // =====================================================================
  console.log('\nProduction build');
  const manifest = JSON.parse(readFileSync(join(prodExt, 'manifest.json'), 'utf8'));
  const devManifest = JSON.parse(readFileSync(join(devExt, 'manifest.json'), 'utf8'));
  const bundle = (dir) =>
    readdirSync(dir, { recursive: true })
      .filter((f) => /\.(js|html|json)$/.test(String(f)))
      .map((f) => readFileSync(join(dir, String(f)), 'utf8'))
      .join('\n');
  const prodBundle = bundle(prodExt);
  const devBundle = bundle(devExt);

  await check('production manifest: minimum permissions, no host permissions, no content scripts', async () => {
    assert(JSON.stringify(manifest.permissions) === '["activeTab","scripting","storage"]', JSON.stringify(manifest.permissions));
    assert(JSON.stringify(manifest.optional_host_permissions) === '["<all_urls>"]', 'optional host permissions');
    assert(!('host_permissions' in manifest), 'host_permissions must be absent');
    assert(!('content_scripts' in manifest) && !('optional_permissions' in manifest) && !('background' in manifest), 'unexpected keys');
    assert(manifest.commands._execute_action.suggested_key.default === 'Alt+Shift+M', 'shortcut');
    assert(manifest.description.length <= 132, 'description length ' + manifest.description.length);
    assert(JSON.stringify(devManifest.host_permissions) === '["http://localhost/*"]', 'dev build has the localhost permission');
  });
  await check('production bundle has no development-only code', async () => {
    for (const marker of ['DEV-PRO', 'fixtureUrl', 'tabUrl', 'batchNoPrompt', 'localhost', 'pageliftSnapshot']) {
      assert(!prodBundle.includes(marker), 'found ' + marker + ' in the production build');
      assert(devBundle.includes(marker), 'the check is meaningless: ' + marker + ' is not in the dev build either');
    }
  });
  await check('production bundle: no access token, and Polar is the only remote address', async () => {
    assert(!/polar_(oat|pat|at|sk|whs)_|Bearer |Authorization/i.test(prodBundle), 'something that looks like an access token or auth header');
    const hosts = [...new Set([...prodBundle.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1].toLowerCase()))].filter((host) => host !== 'www.w3.org').sort();
    assert(JSON.stringify(hosts) === JSON.stringify(['api.polar.sh', 'buy.polar.sh']), 'addresses in the bundle: ' + JSON.stringify(hosts));
    // The build tool's module-preload helper also contains a fetch; it only loads the extension's own files.
    const fetches = [...prodBundle.matchAll(/fetch\(([^,)]*)/g)].map((m) => m[1]).filter((arg) => !/\.href$/.test(arg));
    assert(fetches.length === 1 && /validateUrl/.test(fetches[0]), 'exactly one fetch call, to the licence server: ' + JSON.stringify(fetches));
  });

  const prod = await launch(prodExt);
  profiles.push(prod.profile);
  const page = await prod.context.newPage();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const fixtureTab = await prod.context.newPage();
  await fixtureTab.goto(articleUrl);
  await check('production: test parameters are ignored', async () => {
    await page.goto(prod.base + '?' + new URLSearchParams({ fixtureUrl: articleUrl, tabUrl: articleUrl }));
    await page.waitForFunction(() => document.getElementById('status').textContent !== '');
    assert((await page.locator('#status').innerText()) === 'Unavailable', 'the fixture path must not exist');
    assert((await page.locator('#preview').textContent()) === '', 'nothing was converted');
  });
  let polarMode = 'notfound';
  let polar = await fakePolar(prod.context, () => polarMode);
  const license = () => page.evaluate(async () => (await chrome.storage.sync.get('license')).license ?? null);
  const openPro = async () => {
    await page.goto(prod.base);
    await page.waitForFunction(() => document.getElementById('status').textContent !== '');
    await page.locator('#nav').click();
  };
  const activate = async (key) => {
    await page.locator('#license-key').fill(key);
    await page.locator('#license-submit').click();
  };
  const messageHas = (text) => page.waitForFunction((t) => document.getElementById('license-message').textContent.includes(t), text);

  await check('production: locked Pro view offers the checkout and fits the popup', async () => {
    await openPro();
    assert((await page.locator('#upgrade-link').innerText()) === 'Get Pro · $9 once', 'upgrade button');
    assert(await page.locator('#license-form').isVisible(), 'licence field');
    assert(await page.locator('#pro-unlocked').isHidden(), 'features hidden');
    assert(polar.length === 0, 'no request when there is no licence');
    const granted = await page.evaluate(() => chrome.permissions.getAll());
    assert(granted.origins.length === 0, 'no host access asked for or granted on open: ' + JSON.stringify(granted.origins));
    await shot(page, 'pro-locked');
    const height = await popupHeight(page);
    assert(height <= 600, 'locked Pro view is ' + height + 'px tall; a popup can be 600px at most');
  });
  await check('production: an invalid key (404) shows the invalid message and stays locked', async () => {
    polarMode = 'notfound';
    await activate('PAGE-WRONG-KEY');
    await messageHas('That key is not valid');
    assert(await page.locator('#pro-unlocked').isHidden(), 'locked');
    assert((await license()) === null, 'nothing stored');
    const sent = polar.at(-1);
    assert(sent.method === 'POST' && sent.url === 'https://api.polar.sh/v1/customer-portal/license-keys/validate', sent.url);
    assert(JSON.stringify(sent.body) === JSON.stringify({ key: 'PAGE-WRONG-KEY', organization_id: '841db1f4-7f97-4282-8a31-067c508eedc2', benefit_id: '68ee88c3-4718-4736-bd8e-1b4c2a81d2da' }), JSON.stringify(sent.body));
    assert(!('authorization' in sent.headers) && !('cookie' in sent.headers), 'no token and no cookie are sent');
    await shot(page, 'pro-locked-invalid');
    const height = await popupHeight(page);
    assert(height <= 600, 'with a message the view is ' + height + 'px tall');
  });
  await check('production: a revoked key (200, not granted) is invalid too', async () => {
    polarMode = 'revoked';
    await activate('PAGE-REVOKED');
    await page.waitForFunction(() => document.getElementById('license-submit').textContent === 'Activate');
    await messageHas('That key is not valid');
    assert((await license()) === null, 'nothing stored');
  });
  await check('production: server unreachable or failing shows the connection message', async () => {
    for (const mode of ['offline', 'error']) {
      polarMode = mode;
      await activate('PAGE-ANY');
      await messageHas('Could not reach the licence server');
      assert((await license()) === null && (await page.locator('#pro-unlocked').isHidden()), mode + ': stays locked');
      await page.locator('.feature').first().click();
      await messageHas('This is a Pro feature');
    }
  });
  await check('production: a valid key (200 granted) unlocks Pro and survives a reload', async () => {
    polarMode = 'granted';
    const before = Date.now();
    await activate('  PAGE-VALID-KEY ');
    await page.locator('#pro-unlocked').waitFor({ state: 'visible' });
    includes(await page.locator('#pro-message').innerText(), 'Pro is activated');
    assert((await page.locator('#pro-state').innerText()).toLowerCase() === 'active', 'state tag');
    const stored = await license();
    assert(stored.key === 'PAGE-VALID-KEY' && stored.valid === true && stored.checkedAt >= before, JSON.stringify(stored));
    assert(Object.keys(stored).sort().join() === 'checkedAt,key,valid', 'only key, valid and checkedAt are stored');
    for (const tab of ['template', 'history', 'batch']) {
      await page.locator(`label[for="tab-${tab}"]`).click();
      assert(await page.locator('#panel-' + tab).isVisible(), tab + ' panel opens');
    }
    await shot(page, 'pro-activated');
    const requests = polar.length;
    polarMode = 'notfound';
    await openPro();
    await page.waitForTimeout(600);
    assert(await page.locator('#pro-unlocked').isVisible(), 'still Pro after a reload');
    assert(polar.length === requests, 'a licence checked within the last day is not sent again');
    const granted = await page.evaluate(() => chrome.permissions.getAll());
    assert(granted.origins.length === 0, 'Pro alone does not ask for host access');
  });
  await check('production: "Remove licence" locks Pro again', async () => {
    assert((await page.locator('#deactivate').innerText()) === 'Remove licence', 'button label');
    await page.locator('#deactivate').click();
    await page.locator('#pro-locked').waitFor({ state: 'visible' });
    assert((await license()) === null, 'licence removed from storage');
    await openPro();
    assert(await page.locator('#pro-unlocked').isHidden(), 'locked after a reload');
  });
  await check('production: a stored licence older than a day is checked again and kept when still valid', async () => {
    polarMode = 'granted';
    await page.evaluate(() => chrome.storage.sync.set({ license: { key: 'PAGE-OLD', valid: true, checkedAt: Date.now() - 25 * 3600 * 1000 } }));
    const requests = polar.length;
    const before = Date.now();
    await openPro();
    await page.waitForFunction(async (t) => ((await chrome.storage.sync.get('license')).license?.checkedAt ?? 0) >= t, before);
    assert(polar.length === requests + 1 && polar.at(-1).body.key === 'PAGE-OLD', 'one re-check');
    assert(await page.locator('#pro-unlocked').isVisible(), 'still Pro');
  });
  await check('production: while offline a stored licence keeps Pro', async () => {
    polarMode = 'offline';
    const old = Date.now() - 25 * 3600 * 1000;
    await page.evaluate((checkedAt) => chrome.storage.sync.set({ license: { key: 'PAGE-OLD', valid: true, checkedAt } }), old);
    const requests = polar.length;
    await openPro();
    await page.waitForFunction((n) => true, null);
    for (let i = 0; i < 30 && polar.length === requests; i++) await page.waitForTimeout(100);
    await page.waitForTimeout(400);
    assert(polar.length === requests + 1, 'the re-check was attempted');
    assert(await page.locator('#pro-unlocked').isVisible(), 'Pro is kept');
    assert((await license()).checkedAt === old, 'the stored licence is untouched');
  });
  await check('production: a hand-written "valid" flag is removed after load', async () => {
    polarMode = 'notfound';
    await page.evaluate(() => chrome.storage.sync.set({ license: { key: 'FAKE', valid: true } }));
    await openPro();
    await page.locator('#pro-locked').waitFor({ state: 'visible' });
    assert(await page.locator('#pro-unlocked').isHidden(), 'Pro is gone');
    await page.waitForFunction(async () => !(await chrome.storage.sync.get('license')).license);
    assert(polar.at(-1).body.key === 'FAKE', 'the fake key was checked');
    // The flag used by the first builds unlocks nothing either.
    await page.evaluate(() => chrome.storage.sync.set({ licenseKey: 'DEV-PRO', licenseValid: true }));
    await openPro();
    assert(await page.locator('#pro-unlocked').isHidden(), 'old-style flag does nothing');
    await activate('DEV-PRO');
    await messageHas('That key is not valid');
    assert(polar.at(-1).body.key === 'DEV-PRO', 'in production the development key is just another key, checked by the server');
  });
  await check('REAL request to api.polar.sh with a fake key: the UI shows the invalid-key message', async () => {
    await prod.context.unroute(POLAR);
    const responses = [];
    page.on('response', (r) => r.url().includes('api.polar.sh') && responses.push(r.request().method() + ' ' + r.status()));
    await openPro();
    await activate('PAGE-00000000-0000-0000-0000-E2E-FAKE-KEY');
    await page.waitForFunction(() => document.getElementById('license-message').textContent !== '' && document.getElementById('license-submit').textContent === 'Activate', null, { timeout: 15000 });
    const message = await page.locator('#license-message').innerText();
    console.log('       real responses: ' + JSON.stringify(responses) + ' | message: ' + message);
    includes(message, 'That key is not valid');
    assert(responses.includes('POST 404'), 'expected a real 404 from Polar, saw ' + JSON.stringify(responses));
    assert((await license()) === null, 'nothing stored');
  });
  await prod.context.close();
  await check('the system clipboard was not touched by the run', async () => {
    assert(execFileSync('pbpaste', { encoding: 'utf8' }) === savedClipboard, 'system clipboard changed');
  });
} finally {
  if (execFileSync('pbpaste', { encoding: 'utf8' }) !== savedClipboard) execFileSync('pbcopy', { input: savedClipboard });
  server.close();
  for (const profile of profiles) rmSync(profile, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('Failed: ' + failures.join('; '));
  process.exit(1);
}
