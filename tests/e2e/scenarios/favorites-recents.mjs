import { expect } from '../helpers.mjs';

// Favorites and recently used: home sections, sidebar sections, persistence.
export default async function (page, { base }) {
  await page.goto(base + '/');
  await page.waitForSelector('#homeResults .tool-card');
  expect(await page.locator('#section-favorites').count(), 0);
  expect(await page.locator('#section-recent').count(), 0);

  const fav = page.locator('#section-developer .tool-card[data-tool="sql-formatter"] .fav-btn');
  await fav.click();
  await page.waitForSelector('#section-favorites .tool-card[data-tool="sql-formatter"]');
  await page.waitForSelector('#sideFavorites a[data-tool="sql-formatter"]');
  expect(await page.locator('#section-developer .tool-card[data-tool="sql-formatter"] .fav-btn').getAttribute('aria-pressed'), 'true');

  // Opening a tool records it; the tool page favorite button reflects state.
  await page.locator('.tool-card[data-tool="json-formatter"] a.tool-link').first().click();
  await page.waitForSelector('#workspace');
  expect(await page.locator('#btnFavorite').getAttribute('aria-pressed'), 'false');
  await page.locator('#btnFavorite').click();
  expect(await page.locator('#btnFavorite').getAttribute('aria-pressed'), 'true');
  await page.waitForSelector('#sideRecent a[data-tool="json-formatter"]');

  // Persisted across reloads.
  await page.goto(base + '/');
  await page.waitForSelector('#section-recent .tool-card[data-tool="json-formatter"]');
  const favIds = await page.$$eval('#section-favorites .tool-card', (els) => els.map((e) => e.dataset.tool));
  expect(JSON.stringify(favIds), JSON.stringify(['json-formatter', 'sql-formatter']));

  // Clearing recents.
  await page.locator('#section-recent button', { hasText: 'Clear' }).click();
  await page.waitForFunction(() => !document.querySelector('#section-recent'));
  // Unfavourite.
  await page.locator('#section-favorites .tool-card[data-tool="sql-formatter"] .fav-btn').click();
  await page.waitForFunction(() => !document.querySelector('#section-favorites .tool-card[data-tool="sql-formatter"]'));
}
