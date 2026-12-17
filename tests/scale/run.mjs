/**
 * Scalability: the real shell with simulated registries of 100 / 250 / 500 / 1000 tools.
 * Measures app start, home render, DOM size, search latency, sidebar category expansion,
 * global search, navigation to a tool and JS heap. Simulated tools exist only under
 * tests/scale/ (never built or deployed).   node tests/scale/run.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { root, serve, findBrowser } from '../e2e/run.mjs';

const { pageHtml } = await import('../../scripts/routes.mjs');
writeFileSync(join(root, 'tests/scale/index.html'), pageHtml({ title: 'Scale test', description: 'Simulated registry', css: '../../src/styles/app.css', js: 'boot.js' }));

const LIMITS = { searchMs: 20, searchRenderMs: 50, homeRenderMs: 100, appStartMs: 200, navMs: 150, homeDomNodes: 6000 };
const server = await serve(root);
const base = 'http://127.0.0.1:' + server.address().port + '/tests/scale/';
const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)]; };
const r1 = (n) => Math.round(n * 10) / 10;
const rows = [];
let failed = false;

for (const n of [100, 250, 500, 1000]) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript((count) => sessionStorage.setItem('simCount', String(count)), n);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base);
  await page.waitForSelector('#homeResults .tool-card');
  await page.waitForTimeout(300);
  const start = await page.evaluate(() => ({
    appStart: performance.getEntriesByName('app-start')[0].duration,
    homeRender: Number(document.querySelector('#homeResults').dataset.renderMs),
    dom: document.getElementsByTagName('*').length,
    cards: document.querySelectorAll('.tool-card').length,
    sideLinks: document.querySelectorAll('#sidebar a.side-link').length,
    count: document.querySelector('#categoryChips [data-category=""] .count').textContent,
  }));
  if (start.count !== String(n)) errors.push('expected ' + n + ' tools, chip says ' + start.count);

  // Search latency (input -> results rendered).
  const search = [];
  const searchOnly = [];
  const queries = [];
  for (const q of ['j', 'json', 'image conv', 'calculator', 'sim', 'zzz', 'qr generator online', 'markdown viewer 3', 'tax', 'x']) {
    await page.fill('#homeSearch', q);
    search.push(Number(await page.locator('#homeResults').getAttribute('data-render-ms')));
    searchOnly.push(Number(await page.locator('#homeResults').getAttribute('data-search-ms')));
    queries.push(q);
  }
  const resultCards = await page.evaluate(() => document.querySelectorAll('.tool-card').length);
  await page.fill('#homeSearch', '');

  // Sidebar: expand the largest category.
  const sideMs = await page.evaluate(() => {
    const btn = /** @type {HTMLElement} */ (document.querySelector('#sidebar .side-cat[aria-expanded="false"]'));
    const t0 = performance.now();
    btn.click();
    return performance.now() - t0;
  });

  // Global search.
  await page.keyboard.press('Control+k');
  await page.waitForSelector('#palette[open]');
  const palMs = await page.evaluate(() => new Promise((resolve) => {
    const input = /** @type {HTMLInputElement} */ (document.querySelector('#paletteInput'));
    const t0 = performance.now();
    input.value = 'json form';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    requestAnimationFrame(() => setTimeout(() => resolve(performance.now() - t0), 0));
  }));
  const palCount = await page.locator('#paletteList [role="option"]').count();
  await page.keyboard.press('Escape');

  // Navigate to a tool and back (click -> painted), twice (second is cached).
  const nav = [];
  for (let i = 0; i < 2; i++) {
    nav.push(await page.evaluate(() => new Promise((resolve) => {
      const t0 = performance.now();
      /** @type {HTMLElement} */ (document.querySelector('#homeResults .tool-card a')).click();
      const check = () => (document.querySelector('#workspace .panel') ? requestAnimationFrame(() => setTimeout(() => resolve(performance.now() - t0), 0)) : requestAnimationFrame(check));
      check();
    })));
    await page.locator('#linkAllTools').click();
    await page.waitForSelector('#homeResults .tool-card');
  }
  const heap = await page.evaluate(() => /** @type {any} */ (performance).memory ? /** @type {any} */ (performance).memory.usedJSHeapSize : 0);
  await context.close();

  const row = {
    tools: n, appStartMs: r1(start.appStart), homeRenderMs: r1(start.homeRender), homeDomNodes: start.dom, homeCards: start.cards, sidebarLinks: start.sideLinks,
    searchMedianMs: r1(median(searchOnly)), searchMaxMs: r1(Math.max(...searchOnly)),
    searchRenderMedianMs: r1(median(search)), searchRenderMaxMs: r1(Math.max(...search)), slowestQuery: queries[search.indexOf(Math.max(...search))], maxResultCards: resultCards,
    sidebarExpandMs: r1(sideMs), paletteQueryMs: r1(palMs), paletteOptions: palCount,
    navFirstMs: r1(nav[0]), navCachedMs: r1(nav[1]), heapMB: r1(heap / 1048576), errors,
  };
  const bad = [];
  if (row.searchMaxMs > LIMITS.searchMs) bad.push('search ' + row.searchMaxMs + ' ms');
  if (row.searchRenderMaxMs > LIMITS.searchRenderMs) bad.push('search + render ' + row.searchRenderMaxMs + ' ms (' + row.slowestQuery + ')');
  if (row.homeRenderMs > LIMITS.homeRenderMs) bad.push('home render ' + row.homeRenderMs + ' ms');
  if (row.appStartMs > LIMITS.appStartMs) bad.push('app start ' + row.appStartMs + ' ms');
  if (row.navCachedMs > LIMITS.navMs) bad.push('navigation ' + row.navCachedMs + ' ms');
  if (row.homeDomNodes > LIMITS.homeDomNodes) bad.push('DOM ' + row.homeDomNodes + ' nodes');
  if (errors.length) bad.push(...errors);
  row.ok = !bad.length;
  if (bad.length) failed = true;
  rows.push(row);
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${String(n).padStart(4)} tools  start ${row.appStartMs} ms · home ${row.homeRenderMs} ms (${row.homeDomNodes} nodes, ${row.homeCards} cards, ${row.sidebarLinks} sidebar links) · search median ${row.searchMedianMs} / max ${row.searchMaxMs} ms (with rendering ${row.searchRenderMedianMs} / ${row.searchRenderMaxMs} ms, slowest "${row.slowestQuery}") · sidebar expand ${row.sidebarExpandMs} ms · palette ${row.paletteQueryMs} ms · nav ${row.navFirstMs}/${row.navCachedMs} ms · heap ${row.heapMB} MB${bad.length ? '\n    ' + bad.join('\n    ') : ''}`);
}
await browser.close();
server.close();
mkdirSync(join(root, 'docs', 'reports'), { recursive: true });
const file = join(root, 'docs', 'reports', 'scale-' + new Date().toISOString().slice(0, 10) + '.json');
writeFileSync(file, JSON.stringify({ date: new Date().toISOString(), limits: LIMITS, browser: 'Edge ' + 'headless', rows }, null, 2));
console.log('Report: ' + file);
process.exit(failed ? 1 : 0);
