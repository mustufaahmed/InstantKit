import { expect, fill, out, status, click, waitStatus } from '../../../tests/e2e/helpers.mjs';

// Regression: the Base64 tool keeps all of its original behaviour after the migration.
export default async function (page) {
  await fill(page, '#inputEditor textarea', 'Hello, 世界 👋');
  await click(page, '#btnEncode');
  expect(await out(page), 'SGVsbG8sIOS4lueVjCDwn5GL');
  expect(await status(page), 'Encoded 18 bytes (UTF-8) to Base64');
  await click(page, '#optUrlSafe');
  expect(await out(page), 'SGVsbG8sIOS4lueVjCDwn5GL'); // no + or / in this input
  expect(await status(page), 'Encoded 18 bytes (UTF-8) to Base64URL');
  await click(page, '#btnSwap');
  expect(await status(page), 'Output moved to input');
  await click(page, '#btnDecode');
  expect(await out(page), 'Hello, 世界 👋');

  // Options re-run the encoding; Arabic round-trips.
  await fill(page, '#inputEditor textarea', 'مرحبا 👋🏽');
  await click(page, '#btnEncode');
  const padded = await out(page);
  await click(page, '#optPadding');
  expect(await out(page), padded.replace(/=+$/, ''));
  await click(page, '#btnReset');
  expect(await status(page), 'Options reset to defaults');
  expect([await page.locator('#optUrlSafe').isChecked(), await page.locator('#optPadding').isChecked(), await page.locator('#optWrap').isChecked()], [false, true, false]);
  await click(page, '#optWrap');
  await fill(page, '#inputEditor textarea', 'x'.repeat(100));
  await page.locator('#inputEditor textarea').press('Control+Enter'); // repeats the last action (encode)
  expect((await out(page)).split('\n')[0].length, 76);
  await click(page, '#optWrap');

  // Errors are reported with the position marked in the input.
  await fill(page, '#inputEditor textarea', 'abc\nnot*base64');
  await click(page, '#btnDecode');
  expect(await status(page), "Cannot decode: Invalid character '*' (U+002A) at position 8");
  expect(await page.locator('#inputEditor .gutter .err').textContent(), '2');
  expect(await out(page), '');
  await fill(page, '#inputEditor textarea', '/w==');
  await click(page, '#btnDecode');
  expect(await status(page), 'Cannot decode: Decoded data is not valid UTF-8 text (1 bytes of binary data)');

  // Copy and Download.
  await fill(page, '#inputEditor textarea', '世界');
  await click(page, '#btnEncode');
  await click(page, '#btnCopy');
  await waitStatus(page, /copied/);
  expect(await page.evaluate(() => navigator.clipboard.readText()), '5LiW55WM');
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  expect(dl.suggestedFilename(), 'encoded.b64.txt');

  // Empty input.
  await click(page, '#btnClear');
  await click(page, '#btnEncode');
  expect(await status(page), 'Input is empty. Type or paste some text first.');

  // Leave some state for the generic layout/theme checks.
  await fill(page, '#inputEditor textarea', 'state');
  await click(page, '#btnEncode');
}
