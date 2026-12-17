import { expect, fill, out, status, click, waitStatus } from '../../../tests/e2e/helpers.mjs';

// Regression: the SQL Formatter keeps all of its original behaviour after the migration.
export default async function (page) {
  const input = '#inputEditor textarea';
  await fill(page, input, 'select a, b from t where x = 1 and y in (1,2)');
  await click(page, '#btnBeautify');
  await waitStatus(page, /^Formatted in /);
  expect(await out(page), 'SELECT\n  a,\n  b\nFROM\n  t\nWHERE\n  x = 1\n  AND y IN (1, 2)');

  // Changing an option re-formats.
  await page.selectOption('#optIndent', 'tab');
  await page.waitForFunction(() => document.querySelector('#outputEditor textarea').value.includes('\ta,'));
  await page.selectOption('#optKeywordCase', 'lower');
  await page.waitForFunction(() => document.querySelector('#outputEditor textarea').value.startsWith('select\n\ta,'));

  // Reset restores defaults and re-formats.
  await click(page, '#btnReset');
  expect(await page.inputValue('#optIndent'), '2');
  expect(await page.inputValue('#optKeywordCase'), 'upper');
  expect(await page.inputValue('#optDialect'), 'sql');
  await page.waitForFunction(() => document.querySelector('#outputEditor textarea').value.startsWith('SELECT\n  a,'));

  // Dialect-specific syntax and Unicode.
  await page.selectOption('#optDialect', 'mysql');
  await fill(page, input, 'select `naïve 名前` from t');
  await page.keyboard.press('Control+Enter');
  await waitStatus(page, /^Formatted in /);
  expect(await out(page), 'SELECT\n  `naïve 名前`\nFROM\n  t');

  // Download uses a .sql file name.
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  expect(dl.suggestedFilename(), 'formatted.sql');

  // Parse error: message with line/column and the line is marked in the gutter.
  await fill(page, input, 'SELECT a\nFROM (x');
  await click(page, '#btnBeautify');
  expect(await waitStatus(page, /^Cannot format/), 'Cannot format SQL: Unexpected end of input (line 2, column 8)');
  expect(await page.locator('#inputEditor .gutter .err').textContent(), '2');
  expect(await out(page), '');

  // Large input (~1 MB) is formatted in the background.
  await page.evaluate(() => {
    const ta = document.querySelector('#inputEditor textarea');
    ta.value = 'select id, name, email from users where id = 1 and active = true;\n'.repeat(16000);
    ta.dispatchEvent(new Event('input'));
  });
  await click(page, '#btnBeautify');
  await waitStatus(page, /^Formatted in /, 60000);
  expect((await page.evaluate(() => document.querySelector('#outputMeta').textContent)).includes('preview'), true);

  // Empty input.
  await click(page, '#btnClear');
  expect(await status(page), 'Ready');
  await click(page, '#btnBeautify');
  expect(await status(page), 'Input is empty. Paste or upload some SQL first.');

  // Leave a small document for the generic checks.
  await fill(page, input, 'select 1');
  await click(page, '#btnBeautify');
  await waitStatus(page, /^Formatted in /);
  expect(await page.locator('#outputTitle').textContent(), 'Formatted SQL');
}
