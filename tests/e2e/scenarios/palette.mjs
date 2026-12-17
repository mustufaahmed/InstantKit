import { expect } from '../helpers.mjs';

// Global search (Ctrl/Cmd+K): keyboard-only open, filter, select, close, focus return.
export default async function (page, { base }) {
  await page.goto(base + '/json-formatter.html');
  await page.waitForSelector('#workspace');
  await page.locator('#inputEditor textarea').click();
  await page.keyboard.press('Control+k');
  await page.waitForSelector('#palette[open]');
  expect(await page.evaluate(() => document.activeElement.id), 'paletteInput');
  // Empty query suggests related tools.
  expect((await page.locator('#paletteList [role="option"]').count()) > 0, true);
  await page.keyboard.type('url enc');
  await page.waitForFunction(() => document.querySelector('#paletteList [role="option"]')?.textContent.includes('URL'));
  expect(await page.locator('#paletteInput').getAttribute('aria-activedescendant') !== null, true);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#main h1')?.textContent === 'URL Encoder / Decoder' || location.pathname === '/url-encoder.html');
  expect(new URL(page.url()).pathname, '/url-encoder.html');
  expect(await page.locator('#palette[open]').count(), 0);

  // Escape closes and returns focus; no results message.
  await page.locator('#btnSearch').click();
  await page.waitForSelector('#palette[open]');
  await page.keyboard.type('qqqzzz');
  await page.waitForFunction(() => /No tools/i.test(document.querySelector('#paletteList')?.textContent || ''));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#palette[open]'));
  expect(await page.evaluate(() => document.activeElement.id), 'btnSearch');
}
