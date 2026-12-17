/**
 * Performance measurements against the production build (dist/, served with the same
 * compression and cache headers as dist/.htaccess):
 *   - cold page loads (desktop, and mobile emulation with 4x CPU throttling): FCP, LCP, CLS,
 *     tool ready time, long tasks, bytes transferred
 *   - cached client-side navigation (click -> workspace painted), median / p95
 *   - home search (keystroke -> results painted, and the search+render time)
 *   - layout switch (vertical <-> horizontal)
 *   - bundle sizes (dist/size-report.json)
 *   - Lighthouse (home + JSON Formatter, mobile and desktop) unless NO_LIGHTHOUSE=1
 * Writes docs/reports/perf-<date>.json and fails when a target is missed.
 *   npm run build && node tests/perf/run.mjs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright-core';
import { root, serve, findBrowser } from '../e2e/run.mjs';

const TARGETS = { initialJsGzipKB: 100, cachedNavMs: 50, searchMs: 20, cls: 0.05 };
const dist = join(root, 'dist');
if (!existsSync(join(dist, 'index.html'))) { console.error('No dist/ build: run npm run build first'); process.exit(1); }
const sizeReport = JSON.parse(readFileSync(join(dist, 'size-report.json'), 'utf8'));

const server = await serve(dist);
const base = 'http://127.0.0.1:' + server.address().port;
const port = 9300 + Math.floor(Math.random() * 500);
const browser = await chromium.launch({ executablePath: findBrowser(), headless: true, args: ['--remote-debugging-port=' + port] });
const browserVersion = browser.version();

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN; };
const p95 = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)]; };
const r1 = (n) => Math.round(n * 10) / 10;

/** In-page observers for LCP, CLS and long tasks, installed before any page script runs. */
const OBSERVERS = () => {
  /** @type {any} */ const w = window;
  w.__perf = { lcp: 0, cls: 0, longTasks: 0, longTaskMs: 0 };
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__perf.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => { for (const e of /** @type {any[]} */ (l.getEntries())) if (!e.hadRecentInput) w.__perf.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) { w.__perf.longTasks++; w.__perf.longTaskMs += e.duration; } }).observe({ type: 'longtask', buffered: true });
  } catch (e) { /* unsupported */ }
};

async function coldLoad(path, profile) {
  const context = await browser.newContext(profile === 'mobile'
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
    : { viewport: { width: 1440, height: 900 } });
  await context.addInitScript(OBSERVERS);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  if (profile === 'mobile') await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  let bytes = 0;
  await cdp.send('Network.enable');
  cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; });
  await page.goto(base + '/' + path, { waitUntil: 'load' });
  await page.waitForSelector(path ? '#workspace' : '#homeResults .tool-card');
  await page.waitForTimeout(1200);
  const m = await page.evaluate(() => {
    const nav = /** @type {PerformanceNavigationTiming} */ (performance.getEntriesByType('navigation')[0]);
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    const ready = performance.getEntriesByType('measure').find((x) => x.name.startsWith('tool-ready:'));
    return { ...(/** @type {any} */ (window).__perf), fcp: fcp ? fcp.startTime : 0, dcl: nav.domContentLoadedEventEnd, load: nav.loadEventEnd, toolReadyAt: ready ? ready.startTime + ready.duration : 0 };
  });
  await context.close();
  return { page: path || 'home', profile, fcp: r1(m.fcp), lcp: r1(m.lcp), cls: Math.round(m.cls * 10000) / 10000, dcl: r1(m.dcl), load: r1(m.load), toolReady: r1(m.toolReadyAt), longTasks: m.longTasks, longTaskMs: r1(m.longTaskMs), transferKB: r1(bytes / 1024) };
}

/** Click a link and time until the target selector exists and a frame has been painted. */
async function timedClick(page, clickSel, doneSel) {
  return page.evaluate(([c, d]) => new Promise((resolve) => {
    const t0 = performance.now();
    /** @type {HTMLElement} */ (document.querySelector(c)).click();
    const check = () => {
      if (document.querySelector(d)) requestAnimationFrame(() => setTimeout(() => resolve(performance.now() - t0), 0));
      else requestAnimationFrame(check);
    };
    check();
  }), [clickSel, doneSel]);
}

async function navigation() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(base + '/');
  await page.waitForSelector('#homeResults .tool-card');
  await page.waitForTimeout(1500);
  const tools = ['json-formatter', 'sql-formatter', 'base64', 'hash-generator', 'timestamp-converter', 'diff-checker'];
  const first = {};
  const cached = [];
  const home = [];
  for (let round = 0; round < 6; round++) {
    for (const id of tools) {
      const ms = await timedClick(page, `#homeResults .tool-card[data-tool="${id}"] a`, '#workspace .panel');
      if (round === 0) first[id] = r1(ms); else cached.push(ms);
      home.push(await timedClick(page, '#linkAllTools', '#homeResults .tool-card'));
    }
  }
  // Tool -> tool through the sidebar (both cached).
  await timedClick(page, '#homeResults .tool-card[data-tool="json-formatter"] a', '#workspace .panel');
  const toolToTool = [];
  for (let i = 0; i < 10; i++) {
    const a = i % 2 ? 'json-formatter' : 'sql-formatter';
    toolToTool.push(await timedClick(page, `#sidebar a.side-link[data-tool="${a}"]`, `#toolBody[data-tool="${a}"] #workspace .panel`));
  }
  // Layout switch.
  const layout = [];
  for (let i = 0; i < 10; i++) {
    const target = i % 2 ? 'vertical' : 'horizontal';
    await page.locator('#btnLayout').click();
    layout.push(await timedClick(page, `#btnLayout-list [data-value="${target}"]`, `#workspace[data-layout="${target}"]`));
  }
  // Search.
  await page.goto(base + '/');
  await page.waitForSelector('#homeResults .tool-card');
  const search = [];
  const searchRender = [];
  for (const q of ['j', 'js', 'json', 'has', 'hash', 'time', 'zzz', 'base 64', 'convert', 'x']) {
    await page.fill('#homeSearch', '');
    const ms = await page.evaluate((text) => new Promise((resolve) => {
      const input = /** @type {HTMLInputElement} */ (document.querySelector('#homeSearch'));
      const results = /** @type {HTMLElement} */ (document.querySelector('#homeResults'));
      const t0 = performance.now();
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      requestAnimationFrame(() => setTimeout(() => resolve([performance.now() - t0, Number(results.dataset.renderMs || 0)]), 0));
    }), q);
    search.push(ms[0]);
    searchRender.push(ms[1]);
  }
  await context.close();
  return {
    firstVisitMs: first,
    cachedToolNavMs: { median: r1(median(cached)), p95: r1(p95(cached)), n: cached.length },
    toolToToolMs: { median: r1(median(toolToTool)), p95: r1(p95(toolToTool)), n: toolToTool.length },
    homeNavMs: { median: r1(median(home)), p95: r1(p95(home)), n: home.length },
    layoutSwitchMs: { median: r1(median(layout)), p95: r1(p95(layout)), n: layout.length },
    searchKeystrokeToPaintMs: { median: r1(median(search)), p95: r1(p95(search)), n: search.length },
    searchAndRenderMs: { median: r1(median(searchRender)), p95: r1(p95(searchRender)), n: searchRender.length },
  };
}

async function runLighthouse() {
  if (process.env.NO_LIGHTHOUSE) return null;
  const { default: lighthouse } = await import('lighthouse');
  const { default: desktopConfig } = await import('lighthouse/core/config/desktop-config.js');
  const out = [];
  for (const path of ['', 'json-formatter.html']) {
    for (const preset of ['mobile', 'desktop']) {
      const r = await lighthouse(base + '/' + path, { port, output: 'json', logLevel: 'error', onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'] }, preset === 'desktop' ? desktopConfig : undefined);
      const lhr = r.lhr;
      const a = (id) => lhr.audits[id] && lhr.audits[id].numericValue;
      out.push({
        page: path || 'home', preset,
        scores: Object.fromEntries(Object.entries(lhr.categories).map(([k, c]) => [k, Math.round(c.score * 100)])),
        fcp: r1(a('first-contentful-paint')), lcp: r1(a('largest-contentful-paint')), tbt: r1(a('total-blocking-time')), cls: Math.round((a('cumulative-layout-shift') || 0) * 10000) / 10000, si: r1(a('speed-index')),
        failedAudits: Object.values(lhr.audits).filter((x) => x.score !== null && x.score < 0.9 && x.scoreDisplayMode !== 'informative' && x.scoreDisplayMode !== 'notApplicable' && x.scoreDisplayMode !== 'manual').map((x) => x.id),
      });
      console.log(`lighthouse ${(path || 'home').padEnd(20)} ${preset.padEnd(8)} ` + Object.entries(out[out.length - 1].scores).map(([k, v]) => k + ' ' + v).join(' · '));
    }
  }
  return out;
}

const cold = [];
for (const profile of ['desktop', 'mobile']) {
  for (const path of ['', 'json-formatter.html', 'sql-formatter.html', 'diff-checker.html', 'hash-generator.html', 'timestamp-converter.html']) {
    const runs = [];
    for (let i = 0; i < 3; i++) runs.push(await coldLoad(path, profile));
    // Median run by LCP.
    runs.sort((a, b) => a.lcp - b.lcp);
    cold.push({ ...runs[1], clsMax: Math.max(...runs.map((r) => r.cls)) });
  }
}
console.log('\nCold loads (median of 3; mobile = 390px, 4x CPU throttle):');
console.log('  page                  profile   FCP    LCP    CLS     tool-ready  long tasks  transfer');
for (const c of cold) console.log(`  ${c.page.padEnd(21)} ${c.profile.padEnd(8)} ${String(c.fcp).padStart(5)}  ${String(c.lcp).padStart(5)}  ${String(c.clsMax).padEnd(6)}  ${String(c.toolReady || '-').padStart(9)}  ${String(c.longTasks).padStart(3)} (${c.longTaskMs} ms)  ${c.transferKB} KB`);

const nav = await navigation();
console.log('\nInteractions (ms):');
for (const [k, v] of Object.entries(nav)) console.log('  ' + k.padEnd(26) + JSON.stringify(v));

const lh = await runLighthouse();
await browser.close();
server.close();

const initialKB = sizeReport.initialJs.gzip / 1024;
const checks = [
  ['initial JS (gzip) KB', r1(initialKB), TARGETS.initialJsGzipKB, initialKB < TARGETS.initialJsGzipKB],
  ['cached tool navigation median ms', nav.cachedToolNavMs.median, TARGETS.cachedNavMs, nav.cachedToolNavMs.median < TARGETS.cachedNavMs],
  ['tool-to-tool navigation median ms', nav.toolToToolMs.median, TARGETS.cachedNavMs, nav.toolToToolMs.median < TARGETS.cachedNavMs],
  ['search + render median ms', nav.searchAndRenderMs.median, TARGETS.searchMs, nav.searchAndRenderMs.median < TARGETS.searchMs],
  ['max CLS (all cold loads)', Math.max(...cold.map((c) => c.clsMax)), TARGETS.cls, Math.max(...cold.map((c) => c.clsMax)) < TARGETS.cls],
];
console.log('\nTargets:');
for (const [name, val, target, ok] of checks) console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(36)} ${val} (target < ${target})`);

const report = {
  date: new Date().toISOString(),
  environment: {
    browser: 'Microsoft Edge (Chromium) ' + browserVersion + ', headless', os: os.type() + ' ' + os.release() + ' ' + os.arch(),
    cpu: os.cpus()[0].model + ' x' + os.cpus().length, memoryGB: Math.round(os.totalmem() / 1073741824), node: process.version,
    server: 'local static server mirroring dist/.htaccess (brotli, immutable assets), no network latency',
  },
  targets: TARGETS, sizes: { initialJs: sizeReport.initialJs, initialCss: sizeReport.initialCss, totalJs: sizeReport.totalJs, perTool: sizeReport.perTool },
  coldLoads: cold, interactions: nav, lighthouse: lh,
  checks: checks.map(([name, value, target, ok]) => ({ name, value, target, ok })),
};
mkdirSync(join(root, 'docs', 'reports'), { recursive: true });
const file = join(root, 'docs', 'reports', 'perf-' + report.date.slice(0, 10) + '.json');
writeFileSync(file, JSON.stringify(report, null, 2));
console.log('\nReport: ' + file);
process.exit(checks.every((c) => c[3]) ? 0 : 1);
