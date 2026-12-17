import { expect } from '../helpers.mjs';

const attr = (page, name) => page.evaluate((n) => document.documentElement.getAttribute(n), name);

// Preferences dialog: each preference applies at once, persists, resets individually and
// all at once; corrupted storage never breaks the app.
export default async function (page, { base }) {
  await page.goto(base + '/json-formatter.html');
  await page.waitForSelector('#workspace');
  await page.locator('#btnPreferences').click();
  await page.waitForSelector('#prefsDialog[open]');

  await page.locator('#prefTheme [data-value="dark"]').click();
  expect(await attr(page, 'data-theme'), 'dark');
  await page.selectOption('#prefFontSize', '16');
  expect(await attr(page, 'data-code-size'), '16');
  await page.locator('#prefWrap').uncheck();
  expect(await attr(page, 'data-wrap'), 'off');
  await page.locator('#prefLines').uncheck();
  expect(await attr(page, 'data-lines'), 'off');
  await page.locator('#prefToolbar [data-value="horizontal"]').click();
  expect(await page.locator('#workspace').getAttribute('data-layout'), 'horizontal');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#prefsDialog[open]'));
  expect(await page.evaluate(() => document.activeElement.id), 'btnPreferences');

  // Persisted and applied before paint on reload.
  await page.reload();
  expect(await attr(page, 'data-theme'), 'dark');
  expect(await attr(page, 'data-code-size'), '16');
  await page.waitForSelector('#workspace');
  expect(await page.locator('#workspace').getAttribute('data-layout'), 'horizontal');

  // Individual reset (editor) leaves theme alone; reset all restores defaults.
  await page.locator('#btnPreferences').click();
  await page.locator('#prefResetEditor').click();
  expect(await attr(page, 'data-code-size'), '13');
  expect(await attr(page, 'data-wrap'), 'on');
  expect(await attr(page, 'data-theme'), 'dark');
  page.once('dialog', (d) => d.accept());
  await page.locator('#prefResetAll').click();
  await page.waitForFunction(() => document.documentElement.dataset.themePref === 'system');
  expect(await page.locator('#workspace').getAttribute('data-layout'), 'vertical');
  await page.keyboard.press('Escape');

  // Stored data contains preferences only.
  await page.locator('#inputEditor textarea').fill('{"secret":"token-123"}');
  await page.locator('#btnBeautify').click();
  const stored = await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(localStorage))) + JSON.stringify(Object.fromEntries(Object.entries(sessionStorage))));
  expect(stored.includes('token-123'), false, 'tool input was persisted');

  // Corrupted storage: the app still starts with defaults.
  await page.evaluate(() => localStorage.setItem('devtools:prefs:v1', '{"theme":'));
  await page.reload();
  await page.waitForSelector('#workspace');
  expect(await page.evaluate(() => document.documentElement.dataset.themePref), 'system');
  await page.evaluate(() => localStorage.setItem('devtools:prefs:v1', JSON.stringify({ theme: 5, sidebar: 'x', editor: { fontSize: 1e9 }, favorites: [{}], recent: 'y', panels: { a: 'b' } })));
  await page.reload();
  await page.waitForSelector('#workspace');
  expect(await attr(page, 'data-code-size'), '13');
}
