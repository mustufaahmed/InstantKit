import { expect, fill, out, status, click, waitStatus } from '../../../tests/e2e/helpers.mjs';

// Regression: the HTML Formatter keeps all of its original behaviour after the migration.
export default async function (page) {
  const input = '#inputEditor textarea';
  const html = '<div><p>Hello   <b>big</b>  <i>世界</i></p><!-- note --><pre>  keep\n  me </pre><script>if (a < b) { document.title = "x" }</script></div>';
  await fill(page, input, html);
  await click(page, '#btnBeautify');
  await waitStatus(page, /^Formatted in /);
  expect(await out(page),
    '<div>\n  <p>Hello <b>big</b> <i>世界</i></p><!-- note -->\n  <pre>  keep\n  me </pre>\n  <script>\n    if (a < b) {\n      document.title = "x"\n    }\n  </script>\n</div>');

  await page.selectOption('#optIndent', 'tab');
  await page.waitForFunction(() => document.querySelector('#outputEditor textarea').value.includes('\n\t<p>'));

  await click(page, '#btnMinify');
  await waitStatus(page, /^Minified in /);
  expect(await out(page), '<div><p>Hello <b>big</b> <i>世界</i></p><pre>  keep\n  me </pre><script>if (a < b) { document.title = "x" }</script></div>');
  // The user's markup was never rendered or run.
  expect((await page.title()).startsWith('HTML Formatter'), true);
  expect(await page.locator('#toolBody b, #toolBody script:not([src])').count(), 0);

  await click(page, '#optRemoveComments');
  await page.waitForFunction(() => document.querySelector('#outputEditor textarea').value.includes('<!-- note -->'));
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  expect(dl.suggestedFilename(), 'minified.html');

  await click(page, '#btnReset');
  expect(await page.isChecked('#optRemoveComments'), true);
  expect(await page.inputValue('#optIndent'), '2');
  expect(await page.inputValue('#optWrap'), '0');

  // Large input (~1.3 MB).
  await page.evaluate(() => {
    const ta = document.querySelector('#inputEditor textarea');
    ta.value = '<div class="row">\n  <span>cell   one</span>\n  <span>cell two</span>\n</div>\n'.repeat(18000);
    ta.dispatchEvent(new Event('input'));
  });
  await click(page, '#btnMinify');
  await waitStatus(page, /^Minified in /, 60000);
  await click(page, '#btnBeautify');
  await waitStatus(page, /^Formatted in /, 60000);

  await click(page, '#btnClear');
  expect(await out(page), '');
  await click(page, '#btnBeautify');
  expect(await status(page), 'Input is empty. Paste or upload some HTML first.');

  // Ctrl+Enter repeats the last operation (beautify); leave a small document for the generic checks.
  await fill(page, input, '<ul><li>a</li></ul>');
  await page.locator(input).press('Control+Enter');
  await waitStatus(page, /^Formatted in /);
  expect(await out(page), '<ul>\n  <li>a</li>\n</ul>');
}
