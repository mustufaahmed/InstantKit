// Regression: the Hash Generator keeps all of its original behaviour after the migration.
import { createHash, randomBytes } from 'node:crypto';
import { expect, fill, status, click, waitStatus } from '../../../tests/e2e/helpers.mjs';

// navigator.clipboard is missing on non-secure (http://) origins; then only the status message is checked.
const clip = (page) => page.evaluate(() => (navigator.clipboard ? navigator.clipboard.readText() : null));

const md5 = (d) => createHash('md5').update(d).digest();
const sha = (d) => createHash('sha256').update(d).digest();
const text = async (page, sel) => (await page.locator(sel).textContent()).trim();

export default async function (page) {
  // MD5 warning is visible.
  expect((await text(page, '#md5Warning')).startsWith('MD5 is broken for security purposes'), true);

  // Live text hashing (RFC 1321 / FIPS 180-4 "abc" vectors).
  await fill(page, '#inputEditor textarea', 'abc');
  await waitStatus(page, /^Hashed 3 bytes of UTF-8 text/);
  expect(await text(page, '#outMd5'), '900150983cd24fb0d6963f7d28e17f72');
  expect(await text(page, '#outSha'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

  // Unicode is hashed as UTF-8.
  const uni = 'Grüße 世界 👋';
  await fill(page, '#inputEditor textarea', uni);
  await waitStatus(page, /^Hashed 19 bytes of UTF-8 text/);
  expect(await text(page, '#outMd5'), md5(uni).toString('hex'));
  expect(await text(page, '#outSha'), sha(uni).toString('hex'));

  // Uppercase and Base64 display.
  await click(page, '#optUpper');
  expect(await text(page, '#outMd5'), md5(uni).toString('hex').toUpperCase());
  await page.selectOption('#optFormat', 'base64');
  expect(await text(page, '#outSha'), sha(uni).toString('base64'));
  expect(await page.locator('#optUpper').isDisabled(), true);
  await click(page, '#btnReset');
  expect(await text(page, '#outSha'), sha(uni).toString('hex'));

  // Compare with an expected hash.
  await fill(page, '#expected', sha(uni).toString('hex').toUpperCase());
  expect((await text(page, '#cmpResult')).startsWith('Match'), true);
  await fill(page, '#expected', md5(uni).toString('base64'));
  expect(await text(page, '#cmpResult'), 'Match The expected value equals the MD5 hash.');
  await fill(page, '#expected', '00' + md5(uni).toString('hex').slice(2));
  expect((await text(page, '#cmpResult')).startsWith('No match'), true);

  // Copy one hash.
  await click(page, '#btnCopySha');
  { const c = await clip(page); if (c !== null) expect(c, sha(uni).toString('hex')); }
  await waitStatus(page, /^SHA-256 hash copied to clipboard$/);

  // Large text (> 1 MB) goes through the worker.
  const big = 'x'.repeat(1500000) + 'é';
  await page.locator('#inputEditor textarea').fill(big);
  await waitStatus(page, /^Hashed 1,500,002 bytes/, 20000);
  expect(await text(page, '#outSha'), sha(big).toString('hex'));
  expect(await text(page, '#outMd5'), md5(big).toString('hex'));

  // File hashing (binary bytes) with progress, in the worker.
  const bin = randomBytes(9 * 1024 * 1024 + 7);
  await page.setInputFiles('#fileInput', { name: 'data.bin', mimeType: 'application/octet-stream', buffer: bin });
  await waitStatus(page, /^Hashed data\.bin/, 30000);
  expect(await text(page, '#outMd5'), md5(bin).toString('hex'));
  expect(await text(page, '#outSha'), sha(bin).toString('hex'));
  expect(await text(page, '#fileName'), 'data.bin');
  expect((await text(page, '#resultMeta')).includes('9,437,191 bytes'), true);
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  expect(dl.suggestedFilename(), 'data.bin.hashes.txt');

  // Empty file is valid input.
  await page.setInputFiles('#fileInput', { name: 'empty.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) });
  await waitStatus(page, /^Hashed empty\.txt/);
  expect(await text(page, '#outMd5'), 'd41d8cd98f00b204e9800998ecf8427e');

  // Back to text, then Clear and an explicit Hash on empty input.
  await click(page, '#btnBackToText');
  expect(await page.locator('#inputEditor textarea').isVisible(), true);
  await click(page, '#btnClear');
  expect(await text(page, '#outMd5'), '');
  await click(page, '#btnHash');
  expect(await status(page), 'Input is empty. Type or paste text, or choose a file to hash.');
  await click(page, '#btnCopyMd5');
  expect(await status(page), 'Nothing to copy yet');

  // MD5 is labelled as unsuitable for security.
  expect(await text(page, '#outMd5 >> xpath=ancestor::tr/th'), 'MD5 insecure');

  // Plain-http pages have no crypto.subtle: the portable SHA-256 gives the same result.
  await page.evaluate(() => Object.defineProperty(crypto, 'subtle', { configurable: true, value: undefined }));
  await fill(page, '#inputEditor textarea', 'abc');
  await waitStatus(page, /^Hashed 3 bytes of UTF-8 text/);
  expect(await text(page, '#outSha'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  await page.evaluate(() => delete crypto.subtle);
}
