import { expect } from '../helpers.mjs';

// All Tools landing page: search, chips, URL state, empty states, fixed-height cards.
export default async function (page, { base }) {
  await page.goto(base + '/');
  await page.waitForSelector('#homeResults .tool-card');
  expect(await page.locator('h1').textContent(), 'All tools');
  expect(await page.title(), 'All tools \u2014 Developer Tools');

  // Every category section shown has tools (empty categories are hidden).
  for (const s of await page.locator('#homeResults .home-section').all()) {
    if ((await s.locator('.tool-card').count()) === 0) throw new Error('empty section shown: ' + (await s.getAttribute('id')));
  }
  // Cards have one fixed height.
  const heights = await page.$$eval('#homeResults .tool-card', (els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().height)))]);
  expect(heights.length, 1, 'card heights ' + heights.join(','));

  // "/" focuses search; search by alias and keyword; URL keeps ?q=.
  await page.locator('body').press('/');
  expect(await page.evaluate(() => document.activeElement.id), 'homeSearch');
  await page.keyboard.type('json beautifier');
  await page.waitForFunction(() => document.querySelector('#section-results .tool-card'));
  expect(await page.locator('#section-results .tool-card').first().getAttribute('data-tool'), 'json-formatter');
  expect(new URL(page.url()).searchParams.get('q'), 'json beautifier');

  // No results: empty state with recovery actions.
  await page.fill('#homeSearch', 'zzqqxx');
  await page.waitForSelector('#emptyResults');
  await page.locator('#emptyResults button', { hasText: 'Clear search' }).click();
  await page.waitForSelector('#homeResults .home-section');
  expect(await page.inputValue('#homeSearch'), '');

  // Category chips filter and sync the URL; the filter survives a reload.
  await page.locator('#categoryChips [data-category="developer"]').click();
  expect(await page.locator('#categoryChips [data-category="developer"]').getAttribute('aria-pressed'), 'true');
  expect(new URL(page.url()).searchParams.get('category'), 'developer');
  const sections = await page.$$eval('#homeResults .home-section', (els) => els.map((e) => e.id));
  expect(JSON.stringify(sections), JSON.stringify(['section-developer']));
  await page.reload();
  await page.waitForSelector('#homeResults .tool-card');
  expect(await page.locator('#categoryChips [data-category="developer"]').getAttribute('aria-pressed'), 'true');
  // Search inside a category, with no match: offers searching all categories.
  await page.fill('#homeSearch', 'jwt');
  await page.waitForSelector('#emptyResults');
  await page.locator('#emptyResults button', { hasText: 'Search all categories' }).click();
  await page.waitForSelector('#section-results .tool-card[data-tool="jwt-decoder"]');

  // tools.html (old directory URL) is canonicalised to the home page, keeping its query.
  await page.goto(base + '/tools.html?q=sql');
  await page.waitForSelector('#section-results .tool-card');
  expect(new URL(page.url()).pathname, '/');
  expect(new URL(page.url()).searchParams.get('q'), 'sql');
}
