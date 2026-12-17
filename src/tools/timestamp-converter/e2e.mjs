// Regression: the Unix Timestamp Converter keeps all of its original behaviour after the migration.
import { expect, fill, status, click, waitStatus } from '../../../tests/e2e/helpers.mjs';

// navigator.clipboard is missing on non-secure (http://) origins; then only the status message is checked.
const clip = (page) => page.evaluate(() => (navigator.clipboard ? navigator.clipboard.readText() : null));

const cell = (page, table, k) => page.locator('#' + table + ' [data-k="' + k + '"]').textContent();

async function pickZone(page, query, zone) {
  await fill(page, '#tzFilter', query);
  await page.selectOption('#tzSelect', zone);
  expect(await page.locator('#tzSelect').inputValue(), zone);
}

export default async function (page) {
  // Live clock and an initial conversion of "now".
  const sec = Number(await page.locator('#nowSec').textContent());
  expect(Math.abs(sec - Date.now() / 1000) < 5, true, 'live seconds');
  expect((await page.locator('#nowMs').textContent()).length, 13);
  expect(await page.locator('#tsTable').isVisible(), true);

  // Time zone list: UTC first, browser zone second.
  const first = await page.locator('#tzSelect option').first().getAttribute('value');
  expect(first, 'UTC');

  // Seconds -> date in Asia/Kolkata (+05:30).
  await pickZone(page, 'kolkata', 'Asia/Kolkata');
  await fill(page, '#tsInput', '1700000000');
  await click(page, '#btnTsConvert');
  expect(await cell(page, 'tsTable', 'utcIso'), '2023-11-14T22:13:20.000Z');
  expect(await cell(page, 'tsTable', 'zoneIso'), '2023-11-15T03:43:20.000+05:30');
  expect(await cell(page, 'tsTable', 'zoneLong'), 'Wednesday, November 15, 2023 at 03:43:20 GMT+05:30');
  expect(await cell(page, 'tsTable', 'rfc2822'), 'Wed, 15 Nov 2023 03:43:20 +0530');
  expect(await cell(page, 'tsTable', 'dayOfWeek'), 'Wednesday');
  expect(await cell(page, 'tsTable', 'relative'), '3 years ago');
  expect((await page.locator('#tsHint').textContent()).startsWith('Auto-detected seconds (10 digits'), true);

  // Milliseconds auto-detected; explicit unit override.
  await fill(page, '#tsInput', '1700000000123');
  await click(page, '#btnTsConvert');
  expect(await cell(page, 'tsTable', 'utcIso'), '2023-11-14T22:13:20.123Z');
  expect(await cell(page, 'tsTable', 'seconds'), '1700000000.123');
  expect((await page.locator('#tsHint').textContent()).startsWith('Auto-detected milliseconds'), true);
  await page.selectOption('#tsUnit', 'ms');
  await fill(page, '#tsInput', '0');
  await click(page, '#btnTsConvert');
  expect(await cell(page, 'tsTable', 'utcIso'), '1970-01-01T00:00:00.000Z');

  // Negative + decimal seconds.
  await page.selectOption('#tsUnit', 's');
  await fill(page, '#tsInput', '-1.5');
  await click(page, '#btnTsConvert');
  expect(await cell(page, 'tsTable', 'utcIso'), '1969-12-31T23:59:58.500Z');
  expect(await cell(page, 'tsTable', 'milliseconds'), '-1500');

  // Errors.
  await fill(page, '#tsInput', '12abc');
  await click(page, '#btnTsConvert');
  expect(await status(page), 'Not a number: "a" is not allowed.');
  expect(await page.locator('#tsError').isVisible(), true);
  expect(await page.locator('#tsTable').isVisible(), false);
  await fill(page, '#tsInput', '9000000000000');
  await click(page, '#btnTsConvert');
  expect((await status(page)).startsWith('Out of range'), true);
  await fill(page, '#tsInput', '');
  await click(page, '#btnTsConvert');
  expect(await status(page), 'Input is empty. Enter a Unix timestamp, e.g. 1700000000.');

  // Date -> timestamp in America/New_York: normal, DST gap, ambiguous.
  await pickZone(page, 'new york', 'America/New_York');
  await fill(page, '#dtInput', '2024-07-04T12:00:00');
  await click(page, '#btnDtConvert');
  expect(await cell(page, 'dtTable', 'seconds'), '1720108800');
  expect(await cell(page, 'dtTable', 'zoneIso'), '2024-07-04T12:00:00.000-04:00');
  expect(await page.locator('#dtNote').isVisible(), false);

  await fill(page, '#dtInput', '2024-03-10T02:30:00');
  await click(page, '#btnDtConvert');
  expect(await cell(page, 'dtTable', 'utcIso'), '2024-03-10T07:30:00.000Z');
  expect(await cell(page, 'dtTable', 'zoneIso'), '2024-03-10T03:30:00.000-04:00');
  expect((await page.locator('#dtNote').textContent()).startsWith('02:30:00 does not exist on 2024-03-10 in America/New_York: clocks jumped forward 1 hour'), true);

  await fill(page, '#dtInput', '2024-11-03T01:30:00');
  await click(page, '#btnDtConvert');
  expect(await cell(page, 'dtTable', 'seconds'), '1730611800');
  expect((await page.locator('#dtNote').textContent()).includes('Using the earlier occurrence, UTC-04:00. The later one, UTC-05:00, is 1730615400 s'), true);

  // Changing the zone re-converts: Kathmandu +05:45.
  await pickZone(page, 'kathmandu', 'Asia/Kathmandu');
  await fill(page, '#dtInput', '2024-06-01T12:00:00');
  expect(await cell(page, 'dtTable', 'utcIso'), '2024-06-01T06:15:00.000Z');

  // Unknown zone filter.
  await fill(page, '#tzFilter', 'nowhere-zone');
  expect(await page.locator('#tzSelect option').first().textContent(), 'No zone matches "nowhere-zone"');

  // Results update live while typing (no Convert click), inside the aria-live result region.
  await fill(page, '#tzFilter', '');
  await page.selectOption('#tzSelect', 'UTC');
  await page.selectOption('#tsUnit', 'auto');
  await fill(page, '#tsInput', '86400');
  await page.waitForFunction(() => document.querySelector('#tsTable [data-k="utcIso"]').textContent === '1970-01-02T00:00:00.000Z');
  expect(await page.locator('#resultBody').getAttribute('aria-live'), 'polite');

  // Use now, Copy, Download, Reset, Clear.
  await click(page, '#btnReset');
  expect(await page.locator('#tsUnit').inputValue(), 'auto');
  await click(page, '#btnNow');
  expect(Math.abs(Number(await page.locator('#tsInput').inputValue()) - Date.now() / 1000) < 5, true);
  expect(await page.locator('#dtTable').isVisible(), true);
  await click(page, '#btnCopyNowMs');
  { const c = await clip(page); if (c !== null) expect(/^\d{13}$/.test(c), true); }
  await page.locator('#tsTable [data-k="utcIso"] + button').click();
  await waitStatus(page, /^UTC \(ISO 8601\) copied to clipboard$/);
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownloadTs')]);
  expect(dl.suggestedFilename(), 'timestamp.txt');
  await click(page, '#btnClear');
  expect(await page.locator('#tsTable').isVisible(), false);
  expect(await page.locator('#dtTable').isVisible(), false);
  await click(page, '#btnCopyTs');
  expect(await status(page), 'Nothing to copy yet');
}
