import { expect } from '../helpers.mjs';

// Layout preference priority (per-tool > global > default), panel resizing (keyboard,
// persisted, reset) and Focus Mode.
export default async function (page, { base }) {
  await page.goto(base + '/json-formatter.html');
  await page.waitForSelector('#workspace');
  const layout = () => page.locator('#workspace').getAttribute('data-layout');
  const orient = () => page.locator('#toolbar').getAttribute('data-orientation');
  expect(await layout(), 'vertical');
  expect(await orient(), 'vertical');

  // Per-tool override.
  await page.locator('#btnLayout').click();
  await page.locator('#btnLayout-list [data-value="horizontal"]').click();
  expect(await layout(), 'horizontal');
  expect(await orient(), 'horizontal');
  // Other io tools keep the default.
  await page.goto(base + '/sql-formatter.html');
  await page.waitForSelector('#workspace');
  expect(await layout(), 'vertical');
  // Global preference applies where there is no override; the override still wins.
  await page.locator('#btnPreferences').click();
  await page.locator('#prefToolbar [data-value="horizontal"]').click();
  await page.keyboard.press('Escape');
  expect(await layout(), 'horizontal');
  await page.locator('#btnLayout').click();
  await page.locator('#btnLayout-list [data-value="vertical"]').click();
  expect(await layout(), 'vertical');
  await page.goto(base + '/json-formatter.html');
  await page.waitForSelector('#workspace');
  expect(await layout(), 'horizontal');
  // Reset the tool's layout: falls back to the global preference.
  await page.locator('#btnLayout').click();
  await page.locator('#layoutReset').click();
  expect(await layout(), 'horizontal');

  // Narrow container: stacked fallback regardless of preference, restored when wide again.
  await page.setViewportSize({ width: 600, height: 900 });
  await page.waitForFunction(() => document.querySelector('#workspace').dataset.layout === 'stacked');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForFunction(() => document.querySelector('#workspace').dataset.layout === 'horizontal');

  // A vertical toolbar needs room for three columns: medium widths fall back to horizontal.
  await page.goto(base + '/sql-formatter.html');
  await page.waitForSelector('#workspace');
  expect(await layout(), 'vertical');
  await page.setViewportSize({ width: 820, height: 900 });
  await page.waitForFunction(() => document.querySelector('#workspace').dataset.layout === 'horizontal');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForFunction(() => document.querySelector('#workspace').dataset.layout === 'vertical');
  await page.goto(base + '/json-formatter.html');
  await page.waitForSelector('#workspace');

  // Panel resizing with the keyboard, persisted, reset with Enter.
  const rz = page.locator('#panelResizer');
  expect(await rz.getAttribute('role'), 'separator');
  const before = Number(await rz.getAttribute('aria-valuenow'));
  await rz.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const after = Number(await rz.getAttribute('aria-valuenow'));
  if (!(after > before)) throw new Error('resizer did not move: ' + before + ' -> ' + after);
  await page.reload();
  await page.waitForSelector('#panelResizer');
  expect(Number(await page.locator('#panelResizer').getAttribute('aria-valuenow')), after);
  await page.locator('#panelResizer').focus();
  await page.keyboard.press('Enter');
  expect(Number(await page.locator('#panelResizer').getAttribute('aria-valuenow')), 50);

  // Focus Mode keeps state, hides chrome, Esc exits.
  await page.locator('#inputEditor textarea').fill('[1]');
  await page.locator('#btnFocus').click();
  expect(await page.evaluate(() => document.documentElement.hasAttribute('data-focus')), true);
  expect(await page.locator('#appHeader').isVisible(), false);
  expect(await page.locator('#inputEditor textarea').inputValue(), '[1]');
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.documentElement.hasAttribute('data-focus')), false);
  expect(await page.locator('#appHeader').isVisible(), true);
}
