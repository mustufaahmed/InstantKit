import { expect, fill, out, status, click, waitStatus } from '../../../tests/e2e/helpers.mjs';

// Regression: the YAML Formatter keeps all of its original behaviour after the migration.

export default async function (page) {
  // Format keeps comments and every document; indentation is configurable.
  await fill(page, '#inputEditor textarea', '# config\nserver:\n      host: "例え.jp"   # host\n      ports:\n       - 80\n---\nname: Grüße 👋\n');
  await click(page, '#btnFormat');
  await waitStatus(page, /^Formatted/);
  expect(await out(page), '# config\nserver:\n  host: "例え.jp" # host\n  ports:\n    - 80\n---\nname: Grüße 👋\n');
  expect(await status(page), 'Formatted 2 documents with 2-space indentation');
  await page.selectOption('#optIndent', '4');
  await waitStatus(page, /4-space/);
  expect(await out(page), '# config\nserver:\n    host: "例え.jp" # host\n    ports:\n        - 80\n---\nname: Grüße 👋\n');

  // YAML -> JSON.
  await click(page, '#btnJson');
  await waitStatus(page, /^Converted to JSON/);
  expect(await out(page), '[\n    {\n        "server": {\n            "host": "例え.jp",\n            "ports": [\n                80\n            ]\n        }\n    },\n    {\n        "name": "Grüße 👋"\n    }\n]');
  expect(await status(page), 'Converted to JSON · 2 documents converted to a JSON array');

  // Validation lists every error with line/column and marks the first line.
  await fill(page, '#inputEditor textarea', 'a: 1\nb: [1, 2\nc: 3\na: 4\n');
  await click(page, '#btnValidate');
  await waitStatus(page, /^Invalid YAML/);
  const issues = await page.locator('#issues .notice.error').count();
  expect(issues >= 2, true, 'expected several errors, got ' + issues);
  expect(await page.locator('#inputEditor .gutter .err').textContent(), '3');
  expect((await page.locator('#issues .notice.error').last().textContent()).includes('Map keys must be unique [DUPLICATE_KEY]'), true);

  // Duplicate keys are errors and Format refuses invalid input.
  await fill(page, '#inputEditor textarea', 'key: 1\nkey: 2\n');
  await click(page, '#btnFormat');
  await waitStatus(page, /^Invalid YAML/);
  expect(await status(page), 'Invalid YAML: Map keys must be unique (line 2, column 1)');
  expect(await out(page), '');

  // Valid input with a warning.
  await fill(page, '#inputEditor textarea', 'a: !custom 1\n');
  await click(page, '#btnValidate');
  await waitStatus(page, /^Valid YAML/);
  expect(await status(page), 'Valid YAML (1 document) · 1 warning');
  expect(await page.locator('#issues .notice.warn').count(), 1);

  // Alias bomb is refused by JSON conversion.
  await fill(page, '#inputEditor textarea', 'a: &a [x, x]\nb: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]\nc: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]\nd: &d [*c,*c,*c,*c,*c,*c,*c,*c,*c]\ne: [*d,*d,*d,*d,*d,*d,*d,*d,*d]\n');
  await click(page, '#btnJson');
  await waitStatus(page, /Cannot convert/);

  // Large input stays responsive (runs in a worker).
  const big = Array.from({ length: 5000 }, (_, i) => 'k' + i + ':\n    v: [' + i + ', "ok"]').join('\n') + '\n';
  // (Playwright's fill() is very slow for multi-line text, so set the value directly and fire 'input'.)
  await page.evaluate((b) => { const ta = document.querySelector('#inputEditor textarea'); ta.value = b; ta.dispatchEvent(new Event('input')); }, big);
  await page.selectOption('#optIndent', '2');
  await click(page, '#btnFormat');
  await waitStatus(page, /^Formatted 1 document/, 30000);
  expect((await out(page)).startsWith('k0:\n  v: [ 0, "ok" ]\nk1:'), true);

  // Reset and Clear, then empty input.
  await click(page, '#btnReset');
  expect(await page.locator('#optIndent').inputValue(), '2');
  await click(page, '#btnClear');
  expect(await out(page), '');
  await click(page, '#btnFormat');
  expect(await status(page), 'Input is empty. Type or paste some YAML first.');

  // Ctrl+Enter repeats the last action; Copy and Download.
  await fill(page, '#inputEditor textarea', 'ar:   مرحبا\nlist:\n - 1\n');
  await page.locator('#inputEditor textarea').press('Control+Enter');
  await waitStatus(page, /^Formatted 1 document/);
  expect(await out(page), 'ar: مرحبا\nlist:\n  - 1\n');
  await click(page, '#btnCopy');
  await waitStatus(page, /copied/);
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n'), 'ar: مرحبا\nlist:\n  - 1\n');
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  expect(dl.suggestedFilename(), 'formatted.yaml');
  await click(page, '#btnJson');
  await waitStatus(page, /^Converted to JSON/);
  const [dl2] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  expect(dl2.suggestedFilename(), 'converted.json');
}
