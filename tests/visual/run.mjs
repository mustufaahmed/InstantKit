/**
 * Visual regression + layout integrity.
 *
 * For each scenario x viewport (1920/1440/1280/1024/768/390/320 and 1440 at 125/150/200% zoom):
 *   - layout checks: no horizontal page overflow, no overlapping visible controls in the
 *     header / toolbar / panel heads, no control clipped by its container
 *   - screenshot compared with the approved baseline in tests/visual/baseline/ (pixelmatch)
 * A missing or different baseline FAILS. Baselines are approved deliberately, after looking at
 * the images in tests/visual/output/, with:   UPDATE_BASELINES=1 node tests/visual/run.mjs [filter]
 * (never to make a failing run pass without review — see TOOL_DEVELOPMENT_GUIDE.md).
 *   node tests/visual/run.mjs [name-filter]      E2E_TARGET=dist node tests/visual/run.mjs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { root, startTarget, findBrowser } from '../e2e/run.mjs';

const BASE_DIR = join(root, 'tests', 'visual', 'baseline');
const OUT_DIR = join(root, 'tests', 'visual', 'output');
const UPDATE = !!process.env.UPDATE_BASELINES;
const MAX_DIFF_RATIO = 0.002; // 0.2% of pixels (anti-aliasing noise)
const filter = process.argv.slice(2);

const VIEWPORTS = [
  { name: '1920', width: 1920, height: 1080, zoom: 1 },
  { name: '1440', width: 1440, height: 900, zoom: 1 },
  { name: '1280', width: 1280, height: 800, zoom: 1 },
  { name: '1024', width: 1024, height: 768, zoom: 1 },
  { name: '768', width: 768, height: 1024, zoom: 1 },
  { name: '390', width: 390, height: 844, zoom: 1 },
  { name: '320', width: 320, height: 640, zoom: 1 },
  // Browser zoom: the CSS viewport shrinks by the zoom factor and pixels scale up.
  { name: '1440z125', width: 1152, height: 720, zoom: 1.25 },
  { name: '1440z150', width: 960, height: 600, zoom: 1.5 },
  { name: '1440z200', width: 720, height: 450, zoom: 2 },
];
const SAMPLE_JSON = '{"hotel":"Grand","price":4500.00,"rooms":[{"n":101,"type":"Deluxe","free":true},{"n":102,"type":"Suite","free":false}],"name_ar":"فندق"}';

/** @type {{ name: string, path: string, theme?: string, viewports?: string[], setup?: (page: any) => Promise<void> }[]} */
const SCENARIOS = [
  { name: 'home', path: '' },
  { name: 'home-dark', path: '', theme: 'dark', viewports: ['1440', '390'] },
  { name: 'home-search-empty', path: '?q=zzqq', viewports: ['1440', '390'] },
  { name: 'json', path: 'json-formatter.html', setup: async (p) => { await p.locator('#inputEditor textarea').fill(SAMPLE_JSON); await p.locator('#btnBeautify').click(); } },
  { name: 'json-horizontal', path: 'json-formatter.html', viewports: ['1920', '1440', '1024'], setup: async (p) => {
    await p.locator('#inputEditor textarea').fill(SAMPLE_JSON); await p.locator('#btnBeautify').click();
    await p.locator('#btnLayout').click(); await p.locator('#btnLayout-list [data-value="horizontal"]').click(); await p.mouse.move(0, 0); } },
  { name: 'json-dark-error', path: 'json-formatter.html', theme: 'dark', viewports: ['1440', '390'], setup: async (p) => { await p.locator('#inputEditor textarea').fill('{\n  "a": 1,\n}'); await p.locator('#btnValidate').click(); } },
  { name: 'sql', path: 'sql-formatter.html', viewports: ['1440', '390'] },
  { name: 'diff', path: 'diff-checker.html', viewports: ['1440', '768', '390'] },
  { name: 'regex', path: 'regex-tester.html', viewports: ['1440', '390'] },
  { name: 'jwt', path: 'jwt-decoder.html', viewports: ['1440', '390'] },
  { name: 'cron', path: 'cron-generator.html', viewports: ['1440', '390'] },
  { name: 'rail', path: 'json-formatter.html', viewports: ['1440'], setup: async (p) => { await p.locator('#btnSidebarCollapse').click(); await p.mouse.move(700, 10); } },
  { name: 'prefs', path: '', viewports: ['1440', '390'], setup: async (p) => { await p.locator('#btnPreferences').click(); await p.waitForSelector('#prefsDialog[open]'); } },
  { name: 'palette', path: 'json-formatter.html', viewports: ['1440', '390'], setup: async (p) => { await p.keyboard.press('Control+k'); await p.waitForSelector('#palette[open]'); await p.keyboard.type('json'); } },
  { name: 'drawer', path: 'json-formatter.html', viewports: ['390'], setup: async (p) => { await p.locator('#btnSidebar').click(); await p.waitForTimeout(300); } },
  { name: 'focus', path: 'json-formatter.html', viewports: ['1440'], setup: async (p) => { await p.locator('#btnFocus').click(); await p.mouse.move(0, 0); } },
];

/** Layout integrity checks, run in the page. */
function layoutProblems() {
  const problems = [];
  const overflow = document.documentElement.scrollWidth - window.innerWidth;
  if (overflow > 1) problems.push('horizontal page overflow ' + overflow + 'px');
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return null;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return null;
    if (el.closest('[hidden], [inert], .sidebar[aria-hidden="true"]')) return null;
    return r;
  };
  const groups = ['#appHeader', '#toolbar', '.tool-heading', '.panel-head', '.home-search', '#categoryChips', '.statusbar'];
  for (const sel of groups) {
    for (const container of document.querySelectorAll(sel)) {
      const cr = visible(container);
      if (!cr) continue;
      const items = [...container.querySelectorAll('button, a, input, select, label.check, .kbd, .meta, h1, h2')]
        .filter((el) => !el.closest('.menu, [role="menu"], [role="listbox"]'))
        .map((el) => ({ el, r: visible(el) })).filter((x) => x.r);
      for (let i = 0; i < items.length; i++) {
        const a = items[i];
        // Clipped by its container (only for containers that hide overflow).
        const ov = getComputedStyle(container).overflowX;
        if (ov !== 'visible' && ov !== 'auto' && ov !== 'scroll' && (a.r.right > cr.right + 1 || a.r.left < cr.left - 1)) problems.push(`${sel}: ${describe(a.el)} is clipped`);
        // Clipped by the enclosing panel or viewport (panels hide overflow). Items inside a
        // horizontal scroller (e.g. the category chips) are reachable by scrolling.
        let scroller = false;
        for (let p = a.el.parentElement; p && p !== document.body; p = p.parentElement) {
          const o = getComputedStyle(p).overflowX;
          if (o === 'auto' || o === 'scroll') { scroller = true; break; }
        }
        if (!scroller) {
          const panel = a.el.closest('.panel, .dialog, .app-header, .statusbar');
          const pr = panel ? panel.getBoundingClientRect() : null;
          if (pr && (a.r.right > pr.right + 1 || a.r.left < pr.left - 1)) problems.push(`${sel}: ${describe(a.el)} extends outside its panel`);
          if (a.r.right > window.innerWidth + 1) problems.push(`${sel}: ${describe(a.el)} extends past the viewport`);
        }
        for (let j = i + 1; j < items.length; j++) {
          const b = items[j];
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
          const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
          if (x > 2 && y > 2) problems.push(`${sel}: ${describe(a.el)} overlaps ${describe(b.el)} (${Math.round(x)}x${Math.round(y)})`);
        }
      }
    }
  }
  function describe(el) { return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.textContent ? '("' + el.textContent.trim().slice(0, 18) + '")' : ''); }
  return [...new Set(problems)];
}

mkdirSync(BASE_DIR, { recursive: true });
rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });
const target = await startTarget();
const browser = await chromium.launch({ executablePath: findBrowser(), headless: true, args: ['--font-render-hinting=none', '--disable-lcd-text'] });
let failed = 0;
let total = 0;
let updated = 0;

for (const sc of SCENARIOS) {
  for (const vp of VIEWPORTS) {
    if (sc.viewports && !sc.viewports.includes(vp.name)) continue;
    const name = `${sc.name}@${vp.name}`;
    if (filter.length && !filter.some((f) => name.includes(f))) continue;
    total++;
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.zoom, reducedMotion: 'reduce', colorScheme: 'light', timezoneId: 'UTC', locale: 'en-US' });
    // Time-dependent output (cron next runs, timestamps) must not change between runs.
    await context.clock.setFixedTime(new Date('2026-06-15T09:30:00Z'));
    await context.addInitScript((theme) => {
      localStorage.setItem('devtools:prefs:v1', JSON.stringify({ theme: theme || 'light' }));
    }, sc.theme || 'light');
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(target.base + '/' + sc.path);
    await page.waitForSelector(sc.path.endsWith('.html') ? '#workspace' : '#homeResults');
    await page.waitForLoadState('networkidle');
    if (sc.setup) await sc.setup(page);
    // Stable rendering: no caret, no transitions, settled fonts and layout.
    await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(250);
    const problems = [...errors.map((e) => 'page error: ' + e), ...(await page.evaluate(layoutProblems))];
    const shot = await page.screenshot({ fullPage: false, animations: 'disabled', mask: [page.locator('#status')] });
    await context.close();
    writeFileSync(join(OUT_DIR, name + '.png'), shot);

    const basePath = join(BASE_DIR, name + '.png');
    let visual = '';
    if (UPDATE) { writeFileSync(basePath, shot); updated++; visual = 'baseline written'; }
    else if (!existsSync(basePath)) visual = 'NO APPROVED BASELINE';
    else {
      const a = PNG.sync.read(readFileSync(basePath));
      const b = PNG.sync.read(shot);
      if (a.width !== b.width || a.height !== b.height) visual = `size changed ${a.width}x${a.height} -> ${b.width}x${b.height}`;
      else {
        const diff = new PNG({ width: a.width, height: a.height });
        const n = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0.1 });
        const ratio = n / (a.width * a.height);
        if (ratio > MAX_DIFF_RATIO) { visual = `differs from baseline: ${(ratio * 100).toFixed(2)}% pixels`; writeFileSync(join(OUT_DIR, name + '.diff.png'), PNG.sync.write(diff)); }
      }
    }
    const visualFail = visual && visual !== 'baseline written';
    if (problems.length || visualFail) failed++;
    console.log(`${problems.length || visualFail ? 'FAIL' : 'ok  '} ${name.padEnd(30)} ${visual}${problems.length ? '\n    ' + problems.join('\n    ') : ''}`);
  }
}
await browser.close();
target.close();
console.log(`\n${total - failed}/${total} visual checks passed${updated ? ` (${updated} baselines written — review them in tests/visual/baseline before committing)` : ''}. Screenshots: tests/visual/output/`);
process.exit(failed ? 1 : 0);
