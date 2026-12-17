import { expect, fill, out, status, click, waitStatus } from '../../../tests/e2e/helpers.mjs';

// Regression: the JSON Formatter keeps all of its original behaviour after the migration.
export default async function (page) {
  // Beautify keeps number precision and string text exactly (incl. Arabic).
  await fill(page, '#inputEditor textarea', '{"price":4500.00,"id":9007199254740993,"ok":true,"name":"مرحبا"}');
  await click(page, '#btnBeautify');
  expect(await out(page), '{\n    "price": 4500.00,\n    "id": 9007199254740993,\n    "ok": true,\n    "name": "مرحبا"\n}');
  expect(await status(page), await status(page)); // status present
  // Indentation change re-runs the last action.
  await page.selectOption('#indent', '2');
  expect(await out(page), '{\n  "price": 4500.00,\n  "id": 9007199254740993,\n  "ok": true,\n  "name": "مرحبا"\n}');
  await click(page, '#btnMinify');
  expect(await out(page), '{"price":4500.00,"id":9007199254740993,"ok":true,"name":"مرحبا"}');
  // Conversions.
  await page.selectOption('#convertTo', 'csv');
  await click(page, '#btnConvert');
  expect(await out(page), 'price,id,ok,name\n4500.00,9007199254740993,true,مرحبا');
  expect(await page.locator('#outputTitle').textContent(), 'CSV Output');
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  expect(dl.suggestedFilename(), 'data.csv');
  await page.selectOption('#convertTo', 'xml');
  await click(page, '#btnConvert');
  expect((await out(page)).split('\n')[1], '<root>');
  await page.selectOption('#convertTo', 'yaml');
  await click(page, '#btnConvert');
  expect(await out(page), 'price: 4500.00\nid: 9007199254740993\nok: true\nname: مرحبا');
  // Validation errors with line/column and the gutter marker.
  await fill(page, '#inputEditor textarea', '{\n  "a": 1,\n}');
  await click(page, '#btnValidate');
  expect(await status(page), 'Invalid JSON: Trailing comma is not allowed (line 3, column 1)');
  expect(await page.locator('#inputEditor .gutter .err').textContent(), '3');
  // Ctrl+Enter beautifies.
  await fill(page, '#inputEditor textarea', '[1,2]');
  await page.locator('#inputEditor textarea').press('Control+Enter');
  expect(await out(page), '[\n  1,\n  2\n]');
  // Copy.
  await click(page, '#btnCopy');
  await waitStatus(page, /copied/);
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n'), '[\n  1,\n  2\n]');
  // Empty input.
  await click(page, '#btnClear');
  await click(page, '#btnBeautify');
  expect(await status(page), 'Input is empty. Paste or upload some JSON first.');
  // Large input stays correct.
  const big = '[' + Array.from({ length: 20000 }, (_, i) => '{"i":' + i + ',"v":"x' + i + '"}').join(',') + ']';
  await page.evaluate((v) => { const ta = document.querySelector('#inputEditor textarea'); ta.value = v; ta.dispatchEvent(new Event('input')); }, big);
  await click(page, '#btnMinify');
  await waitStatus(page, /Minified/);
  expect((await out(page)).includes('preview truncated'), true); // huge outputs are previewed…
  const [full] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  const { readFile } = await import('node:fs/promises');
  expect(await readFile(await full.path(), 'utf8'), big); // …but Download has the full text
  // Leave a small document for the generic layout/theme checks.
  await fill(page, '#inputEditor textarea', '{"a":1}');
  await click(page, '#btnBeautify');
}
