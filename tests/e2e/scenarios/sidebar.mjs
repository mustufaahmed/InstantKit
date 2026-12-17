import { expect } from '../helpers.mjs';

// Sidebar: categories expand/collapse (remembered), icon rail (persisted, applied before
// paint), mobile drawer with Escape and backdrop.
export default async function (page, { base }) {
  await page.goto(base + '/');
  await page.waitForSelector('#sidebar .side-cat');
  const cat = page.locator('#sidebar .side-cat[data-category="encoders"]');
  expect(await cat.getAttribute('aria-expanded'), 'false');
  await cat.click();
  expect(await cat.getAttribute('aria-expanded'), 'true');
  await page.waitForSelector('#side-cat-encoders a.side-link');
  await page.reload();
  await page.waitForSelector('#sidebar .side-cat');
  expect(await page.locator('#sidebar .side-cat[data-category="encoders"]').getAttribute('aria-expanded'), 'true');

  // Icon rail.
  await page.locator('#btnSidebarCollapse').click();
  expect(await page.evaluate(() => document.documentElement.dataset.sidebar), 'collapsed');
  const w = await page.locator('#sidebar').evaluate((e) => e.getBoundingClientRect().width);
  if (w > 80) throw new Error('collapsed sidebar is ' + w + 'px wide');
  // Applied by the boot script before any module runs.
  await page.route('**/src/app/main.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  await page.goto(base + '/');
  expect(await page.evaluate(() => document.documentElement.dataset.sidebar), 'collapsed');
  await page.unroute('**/src/app/main.js');
  await page.goto(base + '/');
  await page.waitForSelector('#sidebar .side-cat');
  // A rail category opens that category's listing.
  await page.locator('#sidebar .side-cat[data-category="generators"]').click();
  await page.waitForFunction(() => new URL(location.href).searchParams.get('category') === 'generators');
  await page.locator('#btnSidebarCollapse').click();
  expect(await page.evaluate(() => document.documentElement.dataset.sidebar), 'expanded');

  // Mobile drawer.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(100);
  expect(await page.locator('#sidebar').isVisible() && (await page.locator('#sidebar').evaluate((e) => e.getBoundingClientRect().right)) > 0, false, 'drawer visible before opening');
  await page.locator('#btnSidebar').click();
  expect(await page.evaluate(() => document.documentElement.dataset.drawer), 'open');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.documentElement.dataset.drawer !== 'open');
  await page.locator('#btnSidebar').click();
  await page.locator('#sidebarBackdrop').click({ position: { x: 370, y: 400 } });
  await page.waitForFunction(() => document.documentElement.dataset.drawer !== 'open');
  // Navigating from the drawer closes it.
  await page.locator('#btnSidebar').click();
  await page.locator('#sidebar .side-cat[data-category="developer"]').click();
  await page.locator('#sidebar a.side-link[data-tool="json-formatter"]').first().click();
  await page.waitForSelector('#workspace');
  await page.waitForFunction(() => document.documentElement.dataset.drawer !== 'open');
}
