// Saves still frames of the film: node video/snap.mjs <out-dir> <seconds...>
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
const engine = process.env.EXPLAINER_ROOT || join(homedir(), '.cache/doorlessai/explainer-video');
const { startStaticServer, REPO_ROOT } = await import(join(engine, 'core/render/server.mjs'));
const { launchHeadlessBrowser, resolveTargetUrl } = await import(join(engine, 'core/render/browser.mjs'));
const here = dirname(fileURLToPath(import.meta.url));
const r = resolveTargetUrl(join(here, 'index.html'), '', REPO_ROOT);
const srv = await startStaticServer({ rootDir: REPO_ROOT, extraMount: r.extraMount });
const b = await launchHeadlessBrowser();
const c = await b.newContext({ viewport: { width: 1920, height: 1080 } });
const p = await c.newPage();
p.on('pageerror', (e) => console.log('ERR', e.message));
p.on('requestfailed', (q) => console.log('FAILED', q.url()));
await p.goto(srv.baseUrl + r.urlPath + '?aspect=16:9&capture=1', { waitUntil: 'networkidle' });
fs.mkdirSync(process.argv[2], { recursive: true });
for (const t of process.argv.slice(3)) {
  await p.evaluate((s) => window.seekTo(s), Number(t));
  fs.writeFileSync(join(process.argv[2], 'snap_' + t + '.jpg'), await p.screenshot({ type: 'jpeg', quality: 80 }));
}
await b.close();
await srv.close();
