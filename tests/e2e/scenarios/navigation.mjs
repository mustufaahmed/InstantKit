import { expect } from '../helpers.mjs';

// Client-side navigation: no page reloads, history, focus, titles, direct URLs.
export default async function (page, { base }) {
  await page.goto(base + '/');
  await page.waitForSelector('#homeResults .tool-card');
  await page.evaluate(() => { window.__noReload = true; });

  await page.locator('.tool-card[data-tool="json-formatter"] a.tool-link').click();
  await page.waitForSelector('#workspace');
  expect(new URL(page.url()).pathname, '/json-formatter.html');
  expect(await page.evaluate(() => window.__noReload), true, 'navigation reloaded the page');
  expect(await page.title(), 'JSON Formatter \u2014 Developer Tools');
  expect(await page.locator('#main h1').textContent(), 'JSON Formatter');
  expect(await page.evaluate(() => document.activeElement && document.activeElement.tagName), 'H1');
  // Sidebar: active tool highlighted, its category expanded.
  expect(await page.locator('#sidebar a.side-link[data-tool="json-formatter"][data-section="category"]').getAttribute('aria-current'), 'page');
  expect(await page.locator('#sidebar .side-cat[data-category="developer"]').getAttribute('aria-expanded'), 'true');
  // Breadcrumbs lead back to the category listing.
  expect((await page.locator('.crumbs').textContent()).includes('Developer'), true);

  // Sidebar navigation to another tool, then back / forward.
  await page.locator('#sidebar a.side-link[data-tool="sql-formatter"]').first().click();
  await page.waitForFunction(() => document.querySelector('#main h1')?.textContent === 'SQL Formatter');
  await page.goBack();
  await page.waitForFunction(() => document.querySelector('#main h1')?.textContent === 'JSON Formatter');
  await page.goBack();
  await page.waitForSelector('#homeResults .tool-card');
  await page.goForward();
  await page.waitForFunction(() => document.querySelector('#main h1')?.textContent === 'JSON Formatter');
  expect(await page.evaluate(() => window.__noReload), true, 'history navigation reloaded the page');

  // Header "All tools" returns home.
  await page.locator('#linkAllTools').click();
  await page.waitForSelector('#homeResults .tool-card');

  // Direct URL to every enabled tool loads it (static route pages).
  for (const slug of ['base64', 'diff-checker', 'timestamp-converter']) {
    await page.goto(base + '/' + slug + '.html');
    await page.waitForSelector('#workspace');
  }
}
