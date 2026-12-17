/**
 * Before/after evidence: captures docs/screenshots/after/ with the same names as
 * docs/screenshots/before/ (Phase 1). Old "index" was the JSON Formatter; old "tools" was the
 * directory, now the home page.   node scripts/screenshots.mjs
 */
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { root, startTarget, findBrowser } from '../tests/e2e/run.mjs';

const before = readdirSync(join(root, 'docs/screenshots/before')).filter((f) => f.endsWith('.png'));
const out = join(root, 'docs/screenshots/after');
mkdirSync(out, { recursive: true });
const PAGE = { index: 'json-formatter.html', tools: '' };
const SAMPLE = '{"hotel":"Grand","price":4500.00,"rooms":[{"n":101,"free":true}],"name_ar":"فندق"}';
const target = await startTarget();
const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
for (const f of before) {
  const m = /^(.+)-(\d+)-(light|dark)\.png$/.exec(f);
  if (!m) continue;
  const [, name, width, theme] = m;
  const path = name in PAGE ? PAGE[name] : name + '.html';
  const context = await browser.newContext({ viewport: { width: Number(width), height: Number(width) > 800 ? 900 : 844 }, reducedMotion: 'reduce' });
  await context.addInitScript((t) => localStorage.setItem('devtools:prefs:v1', JSON.stringify({ theme: t })), theme);
  const page = await context.newPage();
  await page.goto(target.base + '/' + path);
  await page.waitForSelector(path ? '#workspace' : '#homeResults .tool-card');
  await page.waitForLoadState('networkidle');
  if (path === 'json-formatter.html') { await page.locator('#inputEditor textarea').fill(SAMPLE); await page.locator('#btnBeautify').click(); }
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(out, f) });
  await context.close();
  console.log('after/' + f);
}
// New platform states with no "before" equivalent.
const extra = [
  ['home-1440-light.png', '', 1440, null], ['home-390-light.png', '', 390, null],
  ['json-horizontal-1440-light.png', 'json-formatter.html', 1440, async (p) => { await p.locator('#btnLayout').click(); await p.locator('#btnLayout-list [data-value="horizontal"]').click(); }],
  ['palette-1440-light.png', 'json-formatter.html', 1440, async (p) => { await p.keyboard.press('Control+k'); await p.keyboard.type('hash'); }],
  ['sidebar-rail-1440-light.png', 'json-formatter.html', 1440, async (p) => { await p.locator('#btnSidebarCollapse').click(); }],
  ['drawer-390-light.png', 'json-formatter.html', 390, async (p) => { await p.locator('#btnSidebar').click(); await p.waitForTimeout(300); }],
];
for (const [f, path, width, setup] of extra) {
  const context = await browser.newContext({ viewport: { width, height: width > 800 ? 900 : 844 }, reducedMotion: 'reduce' });
  await context.addInitScript(() => localStorage.setItem('devtools:prefs:v1', JSON.stringify({ theme: 'light' })));
  const page = await context.newPage();
  await page.goto(target.base + '/' + path);
  await page.waitForSelector(path ? '#workspace' : '#homeResults .tool-card');
  await page.waitForLoadState('networkidle');
  if (setup) await setup(page);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(out, f) });
  await context.close();
  console.log('after/' + f);
}
await browser.close();
target.close();
