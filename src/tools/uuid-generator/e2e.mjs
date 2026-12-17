// Regression: the UUID Generator keeps all of its original behaviour after the migration.
import { readFile } from 'node:fs/promises';
import { expect, fill, out, status, click } from '../../../tests/e2e/helpers.mjs';

// navigator.clipboard is missing on non-secure (http://) origins; then only the status message is checked.
const clip = (page) => page.evaluate(() => (navigator.clipboard ? navigator.clipboard.readText() : null));

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export default async function (page) {
  // One v4 UUID is generated on load.
  expect(V4.test(await out(page)), true, 'initial v4');
  expect((await status(page)).startsWith('Generated 1 UUID (v4)'), true);

  // Many v7 UUIDs: valid, unique, sorted.
  await page.selectOption('#optVersion', '7');
  await fill(page, '#optCount', '10000');
  await click(page, '#btnGenerate');
  expect((await status(page)).startsWith('Generated 10,000 UUIDs (v7)'), true);
  // The editor shows a preview of large outputs; Download has the full list.
  expect((await out(page)).includes('preview truncated'), true);
  const [full] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  expect(full.suggestedFilename(), 'uuids-v7.txt');
  let lines = (await readFile(await full.path(), 'utf8')).replace(/\n$/, '').split('\n');
  expect(lines.length, 10000);
  expect(lines.every((l) => V7.test(l)), true, 'all v7');
  expect(new Set(lines).size, 10000);
  expect([...lines].sort(), lines, 'v7 sorted');
  expect(await page.locator('#btnGenerate').textContent(), 'Regenerate');

  // Format options re-render the same values.
  const first = lines[0];
  await fill(page, '#optCount', '3');
  await click(page, '#btnGenerate');
  lines = (await out(page)).split('\n');
  expect(lines.length, 3);
  expect(lines[0] > first, true, 'v7 later batch sorts after earlier');
  const head = lines[0];
  await click(page, '#optUpper');
  await click(page, '#optHyphens');
  await click(page, '#optBraces');
  lines = (await out(page)).split('\n');
  expect(lines[0], '{' + head.replace(/-/g, '').toUpperCase() + '}');

  // Invalid counts.
  for (const bad of ['0', '10001', '2.5']) {
    await fill(page, '#optCount', bad);
    await click(page, '#btnGenerate');
    expect(await status(page), 'Enter a whole number of UUIDs from 1 to 10,000.');
  }

  // Copy goes to the clipboard.
  await page.locator('#btnReset').click();
  expect(await page.locator('#optCount').inputValue(), '1');
  await page.keyboard.press('Control+Enter');
  const one = await out(page);
  expect(V4.test(one), true, 'after reset: v4');
  await click(page, '#btnCopy');
  { const c = await clip(page); if (c !== null) expect(c, one); }

  // Download.
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  expect(dl.suggestedFilename(), 'uuids-v4.txt');

  // Inspect a v7 UUID (RFC 9562 appendix A.6 example).
  await fill(page, '#inspectInput', '017F22E2-79B0-7CC3-98C4-DC0C0C07398F');
  expect((await page.locator('#inValid').textContent()).trim(), 'Valid UUID');
  expect(await page.locator('#inCanonical').textContent(), '017f22e2-79b0-7cc3-98c4-dc0c0c07398f');
  expect(await page.locator('#inVersion').textContent(), '7 \u2014 Unix Epoch time-based');
  expect((await page.locator('#inTime').textContent()).startsWith('2022-02-22T19:22:22.000Z'), true);
  await fill(page, '#inspectInput', 'not-a-uuid');
  expect((await page.locator('#inValid').textContent()).includes('is not a hexadecimal digit'), true);

  // Clear empties everything; Copy then reports nothing to copy.
  await click(page, '#btnClear');
  expect(await out(page), '');
  await click(page, '#btnCopy');
  expect(await status(page), 'Nothing to copy yet');

  // Fallback path for plain-http pages: without crypto.randomUUID, v4 still comes from getRandomValues.
  const fallback = await page.evaluate(async () => {
    const original = crypto.randomUUID;
    try {
      Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: undefined });
      document.getElementById('btnGenerate').click();
      return document.querySelector('#outputEditor textarea').value;
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: original });
    }
  });
  expect(V4.test(fallback), true, 'v4 without crypto.randomUUID');
}
