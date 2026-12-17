import { expect, fill, out, status, click, waitStatus } from '../../../tests/e2e/helpers.mjs';

// Regression: the URL Encoder / Decoder keeps all of its original behaviour after the migration.
export default async function (page) {
  // Component mode (default) — reference: encodeURIComponent.
  expect((await page.locator('#modeHint').textContent()).startsWith('encodeURIComponent:'), true);
  await fill(page, '#inputEditor textarea', 'a b&c=d/é 👋 世界 مرحبا');
  await click(page, '#btnEncode');
  expect(await out(page), 'a%20b%26c%3Dd%2F%C3%A9%20%F0%9F%91%8B%20%E4%B8%96%E7%95%8C%20%D9%85%D8%B1%D8%AD%D8%A8%D8%A7');
  await click(page, '#btnSwap');
  await click(page, '#btnDecode');
  expect(await out(page), 'a b&c=d/é 👋 世界 مرحبا');

  // Full URL mode keeps the structure; form mode uses '+'.
  await fill(page, '#inputEditor textarea', 'https://example.com/a b?q=é&x=1#top');
  await page.selectOption('#optMode', 'full');
  expect((await page.locator('#modeHint').textContent()).startsWith('encodeURI:'), true);
  await click(page, '#btnEncode');
  expect(await out(page), 'https://example.com/a%20b?q=%C3%A9&x=1#top');
  await page.selectOption('#optMode', 'form');
  expect(await out(page), 'https%3A%2F%2Fexample.com%2Fa+b%3Fq%3D%C3%A9%26x%3D1%23top');
  await fill(page, '#inputEditor textarea', 'caf%C3%A9+cr%C3%A8me');
  await click(page, '#btnDecode');
  expect(await out(page), 'café crème');

  // Malformed sequences are reported with their position and marked.
  await click(page, '#btnReset');
  expect(await page.locator('#optMode').inputValue(), 'component');
  await fill(page, '#inputEditor textarea', 'ok\n%E0%A4%A');
  await click(page, '#btnDecode');
  expect(await status(page), "Cannot decode: Malformed percent-escape '%A' at position 10: '%' must be followed by two hexadecimal digits (encode a literal % as %25)");
  expect(await page.locator('#inputEditor .gutter .err').textContent(), '2');
  expect(await out(page), '');
  await fill(page, '#inputEditor textarea', '%ZZ');
  await click(page, '#btnDecode');
  expect((await status(page)).startsWith("Cannot decode: Malformed percent-escape '%ZZ' at position 1"), true);
  await fill(page, '#inputEditor textarea', 'x%C3');
  await click(page, '#btnDecode');
  expect(await status(page), "Cannot decode: Incomplete UTF-8 sequence '%C3' at position 2: expected 2 bytes, found 1");

  // Parse view.
  await fill(page, '#inputEditor textarea', 'https://user@例え.jp:8080/a%20b?q=caf%C3%A9&tag=x+y&tag=z#sec%201');
  await click(page, '#btnParse');
  expect(await status(page), 'Parsed HTTPS URL for host xn--r8jz45g.jp with 3 query parameters');
  expect(await page.locator('#parseView').isVisible(), true);
  expect(await page.locator('#outputEditor').isVisible(), false);
  expect(await page.locator('#outputMeta').textContent(), '3 parameters');
  const rows = await page.locator('#parseView .params tbody tr').allTextContents();
  expect(rows, ['1qcafé', '2tagx y', '3tagz']);
  expect((await page.locator('#parseView').textContent()).includes('Decoded: /a b'), true);
  await click(page, '#btnCopy');
  await waitStatus(page, /copied/);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(JSON.parse(clip).params, [['q', 'café'], ['tag', 'x y'], ['tag', 'z']]);
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  expect(dl.suggestedFilename(), 'url-parts.json');
  await click(page, '#btnSwap');
  expect(await status(page), 'Nothing to swap yet');
  await fill(page, '#inputEditor textarea', 'not a url');
  await click(page, '#btnParse');
  expect(await status(page), 'Cannot parse: Not a valid absolute URL (it needs a scheme such as https://)');
  expect(await page.locator('#parseView').isVisible(), false);
  expect(await page.locator('#outputEditor').isVisible(), true);

  // Ctrl+Enter repeats the last action; Download names follow it.
  await fill(page, '#inputEditor textarea', 'a b');
  await click(page, '#btnEncode');
  await fill(page, '#inputEditor textarea', 'c d');
  await page.locator('#inputEditor textarea').press('Control+Enter');
  expect(await out(page), 'c%20d');
  const [dl2] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  expect(dl2.suggestedFilename(), 'encoded.txt');

  // Empty input.
  await click(page, '#btnClear');
  await click(page, '#btnEncode');
  expect(await status(page), 'Input is empty. Type or paste some text first.');

  // Leave some state for the generic layout/theme checks.
  await fill(page, '#inputEditor textarea', 'x y');
  await click(page, '#btnEncode');
}
