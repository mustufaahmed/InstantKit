// Regression: the Cron Expression Generator keeps all of its original behaviour after the migration.
import { expect, status, click, waitStatus } from '../../../tests/e2e/helpers.mjs';

const cells = (page, row) => page.locator('#runs tr').nth(row).locator('td').allTextContents();

async function setExpr(page, value) {
  await page.locator('#expr').fill(value);
  await page.locator('#expr').press('Enter');
}

export default async function (page) {
  // Default expression is described (cronstrue is lazy-loaded) and has 10 runs.
  await page.waitForFunction(() => document.getElementById('description').textContent === 'Every 15 minutes');
  expect(await page.locator('#runs tr').count(), 10);
  expect((await status(page)).startsWith('Valid expression'), true);

  // Fixed-time job in the DST gap (America/New_York, 2026-03-08) runs at 03:00 EDT.
  await page.selectOption('#tz', 'America/New_York');
  await page.locator('#from').fill('2026-03-07T12:00:00');
  await page.locator('#from').dispatchEvent('change');
  await setExpr(page, '30 2 * * *');
  await page.waitForFunction(() => document.getElementById('description').textContent === 'At 02:30');
  expect(await cells(page, 0), ['1', '2026-03-08 Sun', '03:00:00', 'EDT (UTC-04:00)', '+14 h']);
  expect(await cells(page, 1), ['2', '2026-03-09 Mon', '02:30:00', 'EDT (UTC-04:00)', '+1 d 13 h']);

  // Expression is reflected into the generator; generator edits rebuild the expression.
  expect(await page.locator('#mode-minute').inputValue(), 'specific');
  expect(await page.locator('[data-field="minute"] input[data-k="values"]').inputValue(), '30');
  await page.selectOption('#mode-hour', 'range');
  await page.locator('[data-field="hour"] input[data-k="from"]').fill('9');
  await page.locator('[data-field="hour"] input[data-k="to"]').fill('17');
  expect(await page.locator('#expr').inputValue(), '30 9-17 * * *');
  await page.selectOption('#mode-dow', 'range');
  await page.locator('[data-field="dow"] input[data-k="from"]').fill('MON');
  await page.locator('[data-field="dow"] input[data-k="to"]').fill('FRI');
  expect(await page.locator('#expr').inputValue(), '30 9-17 * * MON-FRI');
  await page.waitForFunction(() => /Monday through Friday/.test(document.getElementById('description').textContent));
  expect(await cells(page, 0), ['1', '2026-03-09 Mon', '09:30:00', 'EDT (UTC-04:00)', '+1 d 20 h']);

  // Presets and macros.
  await page.selectOption('#preset', '@weekly');
  expect(await page.locator('#expr').inputValue(), '@weekly');
  await page.waitForFunction(() => document.getElementById('description').textContent === 'At 00:00, only on Sunday (@weekly)');
  expect(await page.locator('#mode-dow').inputValue(), 'specific');

  // Feb 29 in UTC.
  await page.selectOption('#tz', 'UTC');
  await page.locator('#from').fill('2026-01-01T00:00:00');
  await page.locator('#from').dispatchEvent('change');
  await setExpr(page, '0 0 29 2 *');
  expect(await cells(page, 0), ['1', '2028-02-29 Tue', '00:00:00', 'UTC (UTC+00:00)', '+2 y 59 d']);

  // Per-field validation errors.
  await setExpr(page, '75 * * * 9');
  expect(await page.locator('#errors li').allTextContents(), ['minute: 75 is out of range 0\u201359', 'day-of-week: 9 is out of range 0\u20137 or SUN\u2013SAT']);
  expect((await status(page)).startsWith('Invalid expression: 2 problems'), true);
  expect(await page.locator('#runs tr').count(), 0);
  await setExpr(page, '* * *');
  expect((await page.locator('#errors li').allTextContents())[0].startsWith('Expected 5 fields'), true);

  // Impossible date.
  await setExpr(page, '0 0 30 2 *');
  expect(await status(page), 'Valid syntax, but this expression never runs');
  expect((await page.locator('#runsNote').textContent()).startsWith('This expression never runs'), true);

  // Seconds field (6 fields) and run count.
  await setExpr(page, '*/15 * * * *');
  await page.selectOption('#count', '50');
  expect(await page.locator('#runs tr').count(), 50);
  await click(page, '#optSeconds');
  expect(await page.locator('#expr').inputValue(), '0 */15 * * * *');
  await page.waitForFunction(() => document.getElementById('description').textContent === 'Every 15 minutes');
  expect(await cells(page, 0), ['1', '2026-01-01 Thu', '00:00:00', 'UTC (UTC+00:00)', '+0 s']);

  // Copy expression and copy runs.
  await click(page, '#btnCopyExpr');
  expect(await page.evaluate(() => navigator.clipboard.readText()), '0 */15 * * * *');
  await click(page, '#btnCopyRuns');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.split(/\r?\n/)[3], '2026-01-01 00:00:00 Thu UTC (UTC+00:00)  2026-01-01T00:00:00.000Z');

  // Download runs.
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownloadRuns')]);
  expect(dl.suggestedFilename(), 'cron-next-runs.txt');

  // Clear -> empty input error; Reset -> defaults.
  await click(page, '#btnClear');
  expect(await page.locator('#expr').inputValue(), '');
  await page.locator('#expr').press('Enter');
  expect(await status(page), 'Expression is empty. Type an expression or choose a preset.');
  await click(page, '#btnReset');
  expect(await page.locator('#expr').inputValue(), '*/15 * * * *');
  expect(await page.locator('#count').inputValue(), '10');
  await waitStatus(page, /^Reset to/);
  expect(await page.locator('#optSeconds').isChecked(), false);
}
