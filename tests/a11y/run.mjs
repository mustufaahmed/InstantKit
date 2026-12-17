/**
 * Accessibility checks with axe-core (WCAG 2.2 A/AA rules) on every page and the main UI
 * states: home, each tool (light + dark), preferences dialog, global search, mobile drawer,
 * collapsed sidebar, horizontal layout, Focus Mode. Fails on any violation.
 *   node tests/a11y/run.mjs            (dev source)     E2E_TARGET=dist node tests/a11y/run.mjs
 */
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { root, startTarget, findBrowser } from '../e2e/run.mjs';

const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core/axe.min.js');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const { TOOLS } = await import(pathToFileURL(join(root, 'src/registry/tools.js')).href);
const target = await startTarget();
const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
// bypassCSP only so the axe script can be injected; the app itself runs unchanged.
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, bypassCSP: true });
const page = await context.newPage();
let failures = 0;
let checks = 0;

async function audit(name, opts = {}) {
  await page.addScriptTag({ path: axePath });
  const res = await page.evaluate(async ({ tags, include }) => {
    // @ts-ignore axe is injected
    const r = await window.axe.run(include ? { include: [include] } : document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 4).map((n) => n.target.join(' ') + ' — ' + (n.failureSummary || '').split('\n').slice(1, 2).join('')) , count: v.nodes.length }));
  }, { tags: TAGS, include: opts.include });
  checks++;
  if (res.length) {
    failures++;
    console.log('FAIL ' + name);
    for (const v of res) console.log(`    [${v.impact}] ${v.id}: ${v.help} (${v.count})\n      ` + v.nodes.join('\n      '));
  } else console.log('ok   ' + name);
}

async function open(path, sel = '#main h1') {
  await page.goto(target.base + '/' + path);
  await page.waitForSelector(sel);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(200);
}

const setTheme = (t) => page.evaluate((x) => { localStorage.setItem('devtools:prefs:v1', JSON.stringify({ ...(JSON.parse(localStorage.getItem('devtools:prefs:v1') || '{}')), theme: x })); }, t);

for (const theme of ['light', 'dark']) {
  await open('');
  await setTheme(theme);
  await open('', '#homeResults .tool-card');
  await audit(`home (${theme})`);
  for (const t of TOOLS.filter((x) => x.enabled)) {
    await open(t.slug + '.html', '#workspace');
    await audit(`${t.id} (${theme})`);
  }
}
await setTheme('system');

// UI states.
await open('json-formatter.html', '#workspace');
await page.locator('#inputEditor textarea').fill('{"a":[1,2,3]}');
await page.locator('#btnBeautify').click();
await audit('json-formatter with output');
await page.locator('#inputEditor textarea').fill('{"a":}');
await page.locator('#btnValidate').click();
await audit('json-formatter with error');
await page.locator('#btnLayout').click();
await audit('layout menu open');
await page.locator('#btnLayout-list [data-value="horizontal"]').click();
await audit('horizontal toolbar');
await page.locator('#btnFocus').click();
await audit('focus mode');
await page.keyboard.press('Escape');
await page.locator('#btnPreferences').click();
await page.waitForSelector('#prefsDialog[open]');
await audit('preferences dialog');
await page.keyboard.press('Escape');
await page.keyboard.press('Control+k');
await page.waitForSelector('#palette[open]');
await page.keyboard.type('hash');
await audit('global search open');
await page.keyboard.press('Escape');
await page.locator('#btnSidebarCollapse').click();
await audit('collapsed sidebar (rail)');
await page.locator('#btnSidebarCollapse').click();
await page.setViewportSize({ width: 390, height: 844 });
await open('', '#homeResults .tool-card');
await audit('home 390px');
await page.locator('#btnSidebar').click();
await page.waitForTimeout(300);
await audit('mobile drawer open');
await open('json-formatter.html', '#workspace');
await audit('json-formatter 390px');

await browser.close();
target.close();
console.log(`\n${checks - failures}/${checks} accessibility checks passed (axe-core, ${TAGS.join(', ')})`);
process.exit(failures ? 1 : 0);
