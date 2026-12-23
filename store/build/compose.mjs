// Builds the Chrome Web Store images and the site images from the captures in store/captures.
//   node store/build/capture.mjs && node store/build/compose.mjs
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const store = join(root, 'store');
const cap = join(store, 'captures');
const docs = join(root, 'docs', 'assets');
mkdirSync(docs, { recursive: true });
const text = JSON.parse(readFileSync(join(cap, 'text.json'), 'utf8'));
const icon = readFileSync(join(root, 'assets', 'icon.svg'), 'utf8');
const img = (name) => pathToFileURL(join(cap, name + '.png')).href;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Markdown shown as text, with headings and fences tinted. */
function markdownHtml(source, maxLines = 999) {
  let inFence = false;
  return source.trimEnd().split('\n').slice(0, maxLines).map((line) => {
    const fence = line.startsWith('```');
    let cls = '';
    if (fence || inFence) cls = 'c';
    else if (/^#{1,6} /.test(line)) cls = 'h';
    else if (/^\|/.test(line)) cls = 't';
    else if (/^>/.test(line)) cls = 'q';
    if (fence) inFence = !inFence;
    return '<span class="' + cls + '">' + (esc(line) || ' ') + '</span>';
  }).join('\n');
}

const css = `
  * { box-sizing: border-box; margin: 0; }
  html, body { width: 100%; height: 100%; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', system-ui, sans-serif; -webkit-font-smoothing: antialiased; color: #10212b; overflow: hidden; }
  .frame { position: relative; width: 100%; height: 100%; display: flex; align-items: center; overflow: hidden;
    background: radial-gradient(90% 120% at 100% 0%, #d9f5ec 0%, transparent 60%), radial-gradient(80% 110% at 0% 100%, #d6eefb 0%, transparent 60%), #f1f8fb; }
  .frame.dark { color: #eaf2f6; background: radial-gradient(90% 120% at 100% 0%, #0d3b36 0%, transparent 60%), radial-gradient(80% 110% at 0% 100%, #0b3148 0%, transparent 60%), #0b1216; }
  .frame.brand { color: #fff; background: radial-gradient(90% 130% at 100% 0%, rgba(255,255,255,.22), transparent 55%), linear-gradient(135deg, #0b8fd0, #0d9f8f 60%, #10b981); }
  .copy { flex: none; }
  .brandrow { display: flex; align-items: center; gap: 14px; font-weight: 700; font-size: 26px; letter-spacing: -0.02em; }
  .brandrow svg { width: 48px; height: 48px; display: block; filter: drop-shadow(0 8px 14px rgba(11, 120, 150, .28)); }
  h1 { font-size: 54px; line-height: 1.06; letter-spacing: -0.035em; font-weight: 750; margin-top: 30px; }
  .lead { font-size: 21px; line-height: 1.5; margin-top: 20px; color: #48606e; }
  .dark .lead { color: #a7bac5; } .brand .lead { color: rgba(255,255,255,.9); }
  ul.ticks { list-style: none; padding: 0; margin-top: 28px; display: grid; gap: 12px; font-size: 19px; }
  ul.ticks li { display: flex; align-items: center; gap: 12px; }
  ul.ticks li::before { content: ''; flex: none; width: 22px; height: 22px; border-radius: 50%; background: #10a37f url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='3.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 12.5l4 4L18 8'/%3E%3C/svg%3E") center / 14px no-repeat; }
  .pop { display: block; border-radius: 20px; box-shadow: 0 40px 80px -30px rgba(10, 60, 80, .45), 0 0 0 1px rgba(16, 33, 43, .08); }
  .dark .pop { box-shadow: 0 40px 90px -30px rgba(0, 0, 0, .8), 0 0 0 1px rgba(255, 255, 255, .1); }
  .abs { position: absolute; }
  .browser { border-radius: 16px; overflow: hidden; background: #fff; box-shadow: 0 40px 80px -34px rgba(10, 60, 80, .45), 0 0 0 1px rgba(16, 33, 43, .1); }
  .browser .bar { height: 38px; display: flex; align-items: center; gap: 7px; padding: 0 14px; background: #eef2f5; border-bottom: 1px solid #dde4ea; }
  .browser .bar i { width: 11px; height: 11px; border-radius: 50%; background: #cfd8df; }
  .browser .bar span { margin-left: 14px; flex: 1; height: 22px; border-radius: 11px; background: #fff; font: 12px/22px ui-monospace, Menlo, monospace; color: #6b7a89; padding: 0 12px; overflow: hidden; white-space: nowrap; }
  .browser img { display: block; width: 100%; }
  .md { border-radius: 16px; background: #fff; box-shadow: 0 40px 80px -34px rgba(10, 60, 80, .45), 0 0 0 1px rgba(16, 33, 43, .1); overflow: hidden; }
  .md .bar { height: 38px; display: flex; align-items: center; padding: 0 16px; font: 600 12.5px/1 ui-monospace, Menlo, monospace; color: #0b7f97; background: #e9f7f6; border-bottom: 1px solid #d5ebea; }
  .md pre { padding: 16px 18px; font: 13px/1.55 ui-monospace, 'SF Mono', Menlo, monospace; color: #2a3b46; white-space: pre-wrap; overflow-wrap: anywhere; }
  .md pre .h { color: #0b6f8f; font-weight: 700; } .md pre .c { color: #0d7d5f; } .md pre .t { color: #6a4bb5; } .md pre .q { color: #7b8896; }
  .label { font: 700 13px/1 -apple-system, system-ui, sans-serif; letter-spacing: .1em; text-transform: uppercase; color: #0b7f97; }
  .arrow { width: 64px; height: 64px; border-radius: 50%; display: grid; place-items: center; background: linear-gradient(135deg, #0ea5e9, #10b981); box-shadow: 0 16px 30px -10px rgba(14, 165, 233, .6); }
  .call { position: absolute; display: flex; align-items: center; gap: 12px; font-size: 18px; font-weight: 600; white-space: nowrap; }
  .call::after { content: ''; width: var(--w, 60px); height: 2px; background: linear-gradient(90deg, #0ea5e9, #10b981); border-radius: 2px; }
  .call small { display: block; font-size: 14.5px; font-weight: 500; color: #5a707d; margin-top: 3px; }
  .price { display: inline-flex; align-items: baseline; gap: 10px; margin-top: 26px; padding: 12px 22px; border-radius: 14px; font-size: 22px; font-weight: 700; color: #fff; background: linear-gradient(135deg, #0ea5e9, #10b981); box-shadow: 0 16px 30px -12px rgba(14, 165, 233, .55); }
  .price span { font-size: 15px; font-weight: 500; opacity: .9; }
`;
const page = (body) => '<!doctype html><html><head><meta charset="utf-8"><style>' + css + '</style></head><body>' + body + '</body></html>';
const brand = '<div class="brandrow">' + icon + 'PageLift</div>';
const whiteIcon = (size) => icon.replace('<svg ', '<svg style="width:' + size + 'px;height:' + size + 'px;filter:none" ').replace('fill="url(#g)"', 'fill="#fff" fill-opacity=".2" stroke="rgba(255,255,255,.55)" stroke-width="2"');
const arrow = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
const browser = (w) => '<div class="browser" style="width:' + w + 'px"><div class="bar"><i></i><i></i><i></i><span>harbournotes.example/how-tides-work</span></div><img src="' + img('page-article') + '"></div>';

const frames = {
  'screenshot-1-one-click': { w: 1280, h: 800, html: page(`<div class="frame">
    <div class="copy" style="margin-left:90px;width:540px">${brand}
      <h1>Any page as clean Markdown, in one click</h1>
      <p class="lead">PageLift finds the article, converts it and copies it the moment you open it.</p>
      <ul class="ticks"><li>Ready to paste into ChatGPT, Claude, Obsidian or Notion</li><li>Keyboard shortcut: Alt+Shift+M</li><li>Pages are converted on your computer</li></ul>
    </div>
    <img class="pop abs" src="${img('main-light')}" style="right:96px;top:68px;width:494px">
  </div>`) },
  'screenshot-2-before-after': { w: 1280, h: 800, html: page(`<div class="frame" style="display:block">
    <div style="position:absolute;left:0;right:0;top:54px;text-align:center"><h1 style="margin:0;font-size:46px">From a cluttered page to clean Markdown</h1>
      <p class="lead" style="margin-top:12px">Menus, adverts, cookie banners and tracking links are left behind.</p></div>
    <div class="abs" style="left:56px;top:206px"><div class="label" style="margin-bottom:12px">The page</div>${browser(560)}</div>
    <div class="abs arrow" style="left:608px;top:420px;z-index:2">${arrow}</div>
    <div class="abs" style="left:664px;top:206px;width:560px"><div class="label" style="margin-bottom:12px">What PageLift copies</div>
      <div class="md"><div class="bar">how-tides-work.md</div><pre>${markdownHtml(text.article, 44)}</pre></div></div>
    <div class="abs" style="left:0;right:0;bottom:0;height:70px;background:linear-gradient(transparent,#eef7fa)"></div>
  </div>`) },
  'screenshot-3-selection-dark': { w: 1280, h: 800, html: page(`<div class="frame dark">
    <div class="copy" style="margin-left:90px;width:540px">${brand}
      <h1 style="font-size:50px">Take the article, a selection or the full page</h1>
      <p class="lead">Select some text first and only that part is converted. Light and dark follow your system.</p>
      <ul class="ticks"><li>Article mode finds the main content</li><li>Selection mode converts what you highlighted</li><li>Full page mode takes everything visible</li></ul>
    </div>
    <img class="pop abs" src="${img('selection-dark')}" style="right:96px;top:68px;width:494px">
  </div>`) },
  'screenshot-4-options': { w: 1280, h: 800, html: page(`<div class="frame">
    <div class="copy" style="margin-left:90px;width:540px">${brand}
      <h1 style="font-size:50px">You decide what goes into the Markdown</h1>
      <ul class="ticks"><li>Title and source link: on or off</li><li>Images: keep them or leave them out</li><li>Word count and approximate token count</li><li>Tables, code blocks and links stay intact</li><li>Copy it, or download a .md file</li></ul>
    </div>
    <img class="pop abs" src="${img('options-light')}" style="right:96px;top:68px;width:494px">
  </div>`) },
  'screenshot-5-pro': { w: 1280, h: 800, html: page(`<div class="frame">
    <div class="copy" style="margin-left:80px;width:470px">${brand}
      <h1 style="font-size:48px">Free for single pages. Pro for more.</h1>
      <ul class="ticks"><li>All tabs in a window, in one go</li><li>Your own header, such as YAML front matter</li><li>History of your last 20 clips, on your device</li></ul>
      <div class="price">$9 once <span>No subscription</span></div>
    </div>
    <img class="pop abs" src="${img('pro-locked-light')}" style="right:330px;top:84px;width:370px">
    <img class="pop abs" src="${img('pro-template-light')}" style="right:50px;top:196px;width:370px">
  </div>`) },
  'promo-small-440x280': { w: 440, h: 280, html: page(`<div class="frame brand" style="flex-direction:column;justify-content:center;gap:0">
    <div style="width:84px;height:84px;filter:drop-shadow(0 12px 18px rgba(0,40,60,.35))">${whiteIcon(84)}</div>
    <div style="font-size:38px;font-weight:750;letter-spacing:-0.03em;margin-top:14px">PageLift</div>
    <div style="font-size:17.5px;margin-top:6px;opacity:.95">Copy any page as clean Markdown</div>
  </div>`) },
  'promo-marquee-1400x560': { w: 1400, h: 560, html: page(`<div class="frame brand">
    <div class="copy" style="margin-left:110px;width:720px">
      <div class="brandrow" style="font-size:34px;gap:18px"><div style="width:64px;height:64px">${whiteIcon(64)}</div>PageLift</div>
      <h1 style="font-size:62px">Any page as clean Markdown, in one click.</h1>
      <p class="lead" style="font-size:23px">For ChatGPT · Claude · Obsidian · Notion</p>
    </div>
    <img class="pop abs" src="${img('main-light')}" style="right:100px;top:56px;width:420px;box-shadow:0 40px 80px -24px rgba(0,40,60,.6)">
  </div>`) },
  'og': { w: 1200, h: 630, dir: docs, html: page(`<div class="frame">
    <div class="copy" style="margin-left:80px;width:600px">${brand}
      <h1 style="font-size:56px">Any page as clean Markdown, in one click</h1>
      <p class="lead">A Chrome extension for ChatGPT, Claude, Obsidian and Notion. Open source.</p>
    </div>
    <img class="pop abs" src="${img('main-light')}" style="right:70px;top:54px;width:400px">
  </div>`) },
};

const chromeDir = join(homedir(), 'Library/Caches/ms-playwright');
const build = readdirSync(chromeDir).filter((n) => /^chromium-\d+$/.test(n)).sort().at(-1);
const appDir = join(chromeDir, build, 'chrome-mac-arm64');
const app = readdirSync(appDir).find((n) => n.endsWith('.app'));
const browserApp = await chromium.launch({ executablePath: join(appDir, app, 'Contents/MacOS', app.replace(/\.app$/, '')), headless: true, args: ['--headless=new'] });
const tmp = join(here, '.frame.html');
try {
  const only = process.argv.slice(2);
  for (const [name, f] of Object.entries(frames)) {
    if (only.length && !only.some((o) => name.includes(o))) continue;
    const ctx = await browserApp.newContext({ viewport: { width: f.w, height: f.h }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    writeFileSync(tmp, f.html);
    await p.goto(pathToFileURL(tmp).href, { waitUntil: 'load' });
    await p.waitForTimeout(150);
    const png = await p.screenshot({ type: 'png' });
    // 24-bit, no alpha channel
    await sharp(png).flatten({ background: '#ffffff' }).removeAlpha().png({ compressionLevel: 9 }).toFile(join(f.dir ?? store, name + '.png'));
    await ctx.close();
    console.log('made', name);
  }
} finally {
  await browserApp.close();
  rmSync(tmp, { force: true });
}

// Images used by the site (760 px wide: sharp on 2x screens at 380 px).
for (const name of ['main-light', 'main-dark', 'selection-light', 'selection-dark', 'options-light', 'options-dark', 'pro-locked-light', 'pro-locked-dark', 'pro-template-light', 'pro-template-dark', 'pro-history-light', 'pro-history-dark']) {
  await sharp(join(cap, name + '.png')).resize({ width: 760 }).removeAlpha().png({ compressionLevel: 9 }).toFile(join(docs, 'popup-' + name + '.png'));
}
await sharp(join(cap, 'page-article.png')).resize({ width: 1180 }).removeAlpha().png({ compressionLevel: 9 }).toFile(join(docs, 'page-before.png'));
copyFileSync(join(root, 'assets', 'icon.svg'), join(docs, 'icon.svg'));
copyFileSync(join(root, 'public', 'icon', '128.png'), join(docs, 'icon-128.png'));
