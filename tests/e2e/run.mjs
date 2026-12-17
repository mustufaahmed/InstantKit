/**
 * End-to-end tests in a real browser (Microsoft Edge or Chrome via playwright-core).
 *
 *   npm run test:e2e                         source build, served from the project root
 *   E2E_TARGET=dist npm run test:e2e         production build in dist/
 *   BASE_URL=http://jsonformatter.test npm run test:e2e   an existing server (e.g. plain http)
 *   node tests/e2e/run.mjs json base64       only tools whose id starts with these
 *
 * For every enabled tool in the registry (direct URL <slug>.html):
 *   - the tool's own scenario (src/tools/<id>/e2e.mjs) runs OFFLINE after the page loaded;
 *   - generic checks: layout switching (if supported) and theme switching keep input and
 *     output unchanged; no horizontal overflow at 390 px and 320 px;
 *   - no console errors, no uncaught exceptions, no HTTP errors, no request to another origin.
 * Shell scenarios (home, search, sidebar, palette, preferences…) live in tests/e2e/scenarios/.
 */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.txt': 'text/plain', '.svg': 'image/svg+xml', '.png': 'image/png', '.xml': 'application/xml' };

/** Minimal static server (no SPA fallback: every route must be a real file). */
export function serve(dir) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    let p = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
    if (p === '' || p.endsWith('/') || p.endsWith('\\')) p += 'index.html';
    const file = join(dir, p);
    if (!file.startsWith(dir) || !existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
    // Mirror the production host config (dist/.htaccess): precompressed files and immutable assets.
    const headers = { 'content-type': (MIME[extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'cache-control': /[\\/]assets[\\/]/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache' };
    const enc = String(req.headers['accept-encoding'] || '');
    let body = file;
    if (/\bbr\b/.test(enc) && existsSync(file + '.br')) { body = file + '.br'; headers['content-encoding'] = 'br'; headers.vary = 'Accept-Encoding'; }
    else if (/\bgzip\b/.test(enc) && existsSync(file + '.gz')) { body = file + '.gz'; headers['content-encoding'] = 'gzip'; headers.vary = 'Accept-Encoding'; }
    res.writeHead(200, headers);
    res.end(await readFile(body));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

export function findBrowser() {
  const candidates = [
    process.env.BROWSER_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  const found = candidates.find((c) => existsSync(c));
  if (!found) throw new Error('No Chromium-based browser found; set BROWSER_PATH');
  return found;
}

/** Start a server for the chosen target; returns { base, close }. */
export async function startTarget() {
  if (process.env.BASE_URL) return { base: process.env.BASE_URL.replace(/\/$/, ''), close() {} };
  const dir = process.env.E2E_TARGET === 'dist' ? join(root, 'dist') : root;
  if (!existsSync(join(dir, 'index.html'))) throw new Error('No index.html in ' + dir + (process.env.E2E_TARGET === 'dist' ? ' (run npm run build)' : ' (run npm run routes)'));
  const server = await serve(dir);
  return { base: 'http://127.0.0.1:' + server.address().port, close: () => server.close() };
}

/**
 * A browser context that records problems: console errors, page errors, HTTP errors and
 * requests to other origins. On plain http (no Clipboard API) copies made through the app's
 * execCommand fallback are recorded so tests can read them with navigator.clipboard.readText().
 */
export async function newContext(browser, base, opts = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true, ...opts });
  await context.addInitScript(() => {
    if (window.isSecureContext || navigator.clipboard) return;
    let copied = '';
    const exec = document.execCommand.bind(document);
    document.execCommand = function (cmd) {
      if (String(cmd).toLowerCase() === 'copy') {
        const el = document.activeElement;
        copied = el && 'value' in el && typeof el.selectionStart === 'number' ? el.value.slice(el.selectionStart, el.selectionEnd) : String(window.getSelection());
      }
      return exec.apply(document, arguments);
    };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => copied } });
  });
  const origin = new URL(base).origin;
  const problems = [];
  context.on('page', (page) => watch(page, origin, problems));
  return { context, problems };
}

function watch(page, origin, problems) {
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console error: ' + m.text()); });
  page.on('pageerror', (e) => problems.push('uncaught: ' + e.message));
  page.on('request', (r) => {
    const u = r.url();
    // Only web requests count (browser-internal pages such as Edge's download hub are not the site's).
    if (/^(https?|wss?):/.test(u) && !u.startsWith(origin + '/')) problems.push('external request: ' + u);
  });
  page.on('response', (r) => { if (r.status() >= 400) problems.push('HTTP ' + r.status() + ': ' + r.url()); });
}

/** Wait until the tool page has mounted its workspace and idle preloading has finished. */
export async function openTool(page, base, slug) {
  const resp = await page.goto(base + '/' + slug + '.html', { waitUntil: 'load' });
  if (!resp || !resp.ok()) throw new Error('page did not load: ' + (resp && resp.status()));
  await page.waitForSelector('#workspace', { timeout: 15000 });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500); // idle-time preloading of libraries and workers
  await page.waitForLoadState('networkidle');
}

async function allValues(page) {
  return page.evaluate(() => [...document.querySelectorAll('#toolBody textarea, #toolBody input, #toolBody select')].map((e) => (e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.value)));
}

async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

/** Generic checks applied to every tool after its scenario. */
async function genericChecks(page, entry) {
  const before = await allValues(page);
  const wsLayout = () => page.locator('#workspace').getAttribute('data-layout');
  if (entry.layouts.length > 1) {
    for (const target of entry.layouts) {
      await page.locator('#btnLayout').click();
      await page.locator('#btnLayout-list [data-value="' + target + '"]').click();
      const got = await wsLayout();
      if (got !== target) throw new Error('layout switch to ' + target + ' gave ' + got);
      const after = await allValues(page);
      if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error('switching layout to ' + target + ' changed tool state');
    }
    await page.locator('#btnLayout').click();
    await page.locator('#layoutReset').click();
    if ((await wsLayout()) !== entry.defaultLayout && entry.defaultLayout === 'vertical') throw new Error('reset layout did not restore ' + entry.defaultLayout);
  }
  // Theme switching keeps state.
  await page.locator('#btnTheme').click();
  await page.locator('#btnTheme-list [data-value="dark"]').click();
  if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== 'dark') throw new Error('dark theme not applied');
  if (JSON.stringify(await allValues(page)) !== JSON.stringify(before)) throw new Error('theme switch changed tool state');
  await page.locator('#btnTheme').click();
  await page.locator('#btnTheme-list [data-value="system"]').click();
  // Responsive: no horizontal page overflow on phones.
  for (const w of [390, 320]) {
    await page.setViewportSize({ width: w, height: 760 });
    await page.waitForTimeout(150);
    const o = await overflow(page);
    if (o > 1) throw new Error('horizontal overflow at ' + w + 'px: ' + o + 'px');
    if ((await wsLayout()) !== 'stacked') throw new Error('workspace not stacked at ' + w + 'px');
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function main() {
  const { TOOLS } = await import(pathToFileURL(join(root, 'src/registry/tools.js')).href);
  const only = process.argv.slice(2);
  const target = await startTarget();
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  const results = [];

  /** @param {string} name @param {(page) => Promise<void>} fn */
  async function runCase(name, fn, ctxOpts) {
    const { context, problems } = await newContext(browser, target.base, ctxOpts);
    const page = await context.newPage();
    const t0 = Date.now();
    let error = null;
    try { await fn(page, context); } catch (e) { error = e; }
    if (!error && problems.length) error = new Error(problems.join('\n    '));
    results.push({ name, ok: !error });
    console.log((error ? 'FAIL ' : 'ok   ') + name.padEnd(34) + String(Date.now() - t0).padStart(6) + ' ms' + (error ? '\n    ' + String(error.stack || error.message).split('\n').filter((l) => !/^\s+at /.test(l) || /scenario|e2e/.test(l)).slice(0, 25).join('\n    ') : ''));
    await context.close();
  }

  for (const entry of TOOLS.filter((t) => t.enabled)) {
    if (only.length && !only.some((o) => entry.id.startsWith(o))) continue;
    const scenario = join(root, 'src', 'tools', entry.id, 'e2e.mjs');
    await runCase(entry.id, async (page, context) => {
      if (!existsSync(scenario)) throw new Error('missing scenario ' + scenario);
      await openTool(page, target.base, entry.slug);
      if (!process.env.ONLINE) await context.setOffline(true);
      const mod = await import(pathToFileURL(scenario).href);
      await mod.default(page, { base: target.base, context, entry });
      await genericChecks(page, entry);
    });
  }

  const shellDir = join(root, 'tests', 'e2e', 'scenarios');
  for (const f of existsSync(shellDir) ? readdirSync(shellDir).filter((x) => x.endsWith('.mjs')).sort() : []) {
    const name = 'shell:' + f.replace(/\.mjs$/, '');
    if (only.length && !only.some((o) => name.startsWith(o) || f.startsWith(o))) continue;
    const mod = await import(pathToFileURL(join(shellDir, f)).href);
    await runCase(name, (page, context) => mod.default(page, { base: target.base, context }));
  }

  await browser.close();
  target.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log('\n' + (results.length - failed) + '/' + results.length + ' passed (' + target.base + ')');
  process.exit(failed ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
