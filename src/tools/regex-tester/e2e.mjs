import { expect, fill, out, status, click, waitStatus } from '../../../tests/e2e/helpers.mjs';

// Regression: the Regex Tester keeps all of its original behaviour after the migration.

export default async function (page) {
  // Empty pattern.
  await page.locator('#pattern').press('Control+Enter');
  expect(await status(page), 'The pattern is empty. Type a regular expression first.');

  // Matching with numbered and named groups, highlighting and replace.
  await fill(page, '#inputEditor textarea', 'Released 2024-01 and 2025-06; Grüße 世界 👋 2026');
  await fill(page, '#pattern', '(?<year>\\d{4})(?:-(\\d{2}))?');
  await waitStatus(page, /^3 matches/);
  expect(await status(page), '3 matches · 2 capture groups (1 named) · ' + (await status(page)).split(' · ')[2]);
  expect(await page.locator('#literal').textContent(), '/(?<year>\\d{4})(?:-(\\d{2}))?/g');
  const rows = await page.locator('#matchTable tbody tr').allTextContents();
  expect(rows[0], '19–162024-01$12024$201<year>2024');
  expect(rows[2], '342–462026$12026$2undefined<year>2026');
  // Every match is highlighted in the test string, alternating colours.
  expect(await page.locator('#inputEditor pre mark').allTextContents(), ['2024-01', '2025-06', '2026']);
  expect(await page.locator('#inputEditor pre mark.alt').count(), 1);
  await fill(page, '#replacement', '[$<year>/$2]');
  await waitStatus(page, /^3 matches/);
  await page.waitForFunction(() => document.querySelector('#outputEditor textarea').value.startsWith('Released ['));
  expect(await out(page), 'Released [2024/01] and [2025/06]; Grüße 世界 👋 [2026/]');

  // Without g only the first match; flags i and d.
  await click(page, '#flag-g');
  await waitStatus(page, /^1 match ·/);
  expect(await out(page), 'Released [2024/01] and 2025-06; Grüße 世界 👋 2026');
  await click(page, '#flag-d');
  await waitStatus(page, /^1 match ·/);
  await page.waitForFunction(() => document.querySelector('#matchTable tbody').textContent.includes('[9–13]'));
  await click(page, '#btnReset');
  expect(await page.locator('#flag-g').isChecked(), true);
  expect(await page.locator('#flag-d').isChecked(), false);
  expect(await page.locator('#replacement').inputValue(), '');

  // Zero-length matches with the u flag do not split the emoji.
  await fill(page, '#inputEditor textarea', '👋a');
  await fill(page, '#pattern', '');
  await fill(page, '#pattern', '(?:)');
  const zeroMarks = (n) => page.waitForFunction((k) => document.querySelectorAll('#inputEditor pre mark.zero').length === k, n, { timeout: 5000 });
  await click(page, '#flag-u');
  await zeroMarks(3); // positions 0, 2 and 3: the surrogate pair is skipped as one code point
  expect(await page.locator('#matchMeta').textContent(), '3 matches');
  await click(page, '#flag-u');
  await zeroMarks(4);
  expect(await page.locator('#matchMeta').textContent(), '4 matches');

  // Invalid pattern.
  await fill(page, '#pattern', '(a');
  await waitStatus(page, /^Invalid regular expression/);
  expect((await status(page)).includes('Unterminated group'), true);
  expect(await page.locator('#pattern').getAttribute('class'), 'input mono invalid');

  // Catastrophic backtracking is stopped by the worker timeout; the page stays responsive.
  await fill(page, '#inputEditor textarea', 'a'.repeat(32) + '!');
  await fill(page, '#pattern', '(a+)+$');
  await waitStatus(page, /^Matching stopped after 1\.5 s/, 8000);
  const alive = await page.evaluate(() => 1 + 1);
  expect(alive, 2);
  // ...and the next pattern works again in a fresh worker.
  await fill(page, '#pattern', 'a+!');
  await waitStatus(page, /^1 match ·/);
  expect(await page.locator('#matchTable tbody tr td:nth-child(2)').first().textContent(), '0–33');
  expect((await status(page)).includes('no timeout protection'), false, 'the worker must be re-created after a timeout (offline)');

  // Large input: match count is capped.
  await page.evaluate(() => {
    const ta = document.querySelector('#inputEditor textarea');
    ta.value = 'ab '.repeat(30000);
    ta.dispatchEvent(new Event('input'));
  });
  await fill(page, '#pattern', 'a');
  await waitStatus(page, /^Stopped after 10,000 matches/);
  expect(await page.locator('#matchTable tbody tr').count(), 1000);
  expect(await page.locator('#matchMeta').textContent(), 'first 10,000 matches (limit reached)');

  // Copy matches as JSON.
  await fill(page, '#inputEditor textarea', 'x1 y22');
  await fill(page, '#pattern', '\\d+');
  await waitStatus(page, /^2 matches/);
  await click(page, '#btnCopyMatches');
  const json = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  expect(json.matches.map((m) => [m.index, m.match]), [[1, '1'], [4, '22']]);

  // Clear.
  await click(page, '#btnClear');
  expect(await page.locator('#pattern').inputValue(), '');
  expect(await page.locator('#matchTable').isVisible(), false);

  // Copy / Download of the replacement; Arabic matching; Ctrl+Enter runs now.
  await fill(page, '#inputEditor textarea', 'hello مرحبا world');
  await click(page, '#flag-u');
  await fill(page, '#pattern', '\\p{Script=Arabic}+');
  await fill(page, '#replacement', '[$&]');
  await page.locator('#pattern').press('Control+Enter');
  await waitStatus(page, /^1 match/);
  await page.waitForFunction(() => document.querySelector('#outputEditor textarea').value === 'hello [مرحبا] world');
  await click(page, '#btnCopy');
  await waitStatus(page, /^Replacement result copied/);
  expect(await page.evaluate(() => navigator.clipboard.readText()), 'hello [مرحبا] world');
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  expect(dl.suggestedFilename(), 'replaced.txt');
  const [dl2] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownloadMatches')]);
  expect(dl2.suggestedFilename(), 'regex-matches.json');
}
