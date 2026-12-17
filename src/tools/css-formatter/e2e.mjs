import { expect, fill, out, status, click, waitStatus } from '../../../tests/e2e/helpers.mjs';

// Regression: the CSS Formatter keeps all of its original behaviour after the migration.
export default async function (page) {
  const input = '#inputEditor textarea';
  const css = '/*! (c) me */\n/* drop */\n.a>b,.c{color:red;width:calc(100% - 2px)}@media (max-width:600px){.a :hover{content:"→ 世界"}}';
  await fill(page, input, css);
  await click(page, '#btnBeautify');
  await waitStatus(page, /^Formatted in /);
  expect(await out(page),
    '/*! (c) me */\n/* drop */\n.a>b,\n.c {\n  color: red;\n  width: calc(100% - 2px)\n}\n\n@media (max-width:600px) {\n  .a :hover {\n    content: "→ 世界"\n  }\n}');

  await page.selectOption('#optIndent', '4');
  await page.waitForFunction(() => document.querySelector('#outputEditor textarea').value.includes('\n    color: red;'));

  await click(page, '#btnMinify');
  await waitStatus(page, /^Minified in /);
  expect(await out(page), '/*! (c) me */.a>b,.c{color:red;width:calc(100% - 2px)}@media (max-width:600px){.a :hover{content:"→ 世界"}}');
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  expect(dl.suggestedFilename(), 'minified.css');

  // Option re-runs the last operation (minify).
  await click(page, '#optKeepLicense');
  await page.waitForFunction(() => document.querySelector('#outputEditor textarea').value.startsWith('.a>b'));
  await click(page, '#btnReset');
  expect(await page.isChecked('#optKeepLicense'), true);
  expect(await page.inputValue('#optIndent'), '2');
  // Reset re-runs the minifier in the worker; wait for its result (the licence comment is kept
  // again) so its status does not replace Copy's. (The status alone is not a signal: it already
  // says "Minified" from the previous run.)
  await page.waitForFunction(() => document.querySelector('#outputEditor textarea').value.startsWith('/*! (c) me */'));
  await waitStatus(page, /^Minified in /);
  expect(await out(page), '/*! (c) me */.a>b,.c{color:red;width:calc(100% - 2px)}@media (max-width:600px){.a :hover{content:"→ 世界"}}');

  // Copy puts the full output on the clipboard.
  await click(page, '#btnCopy');
  expect(await status(page), 'Output copied to clipboard');

  // Large input (~1.3 MB) minifies without blocking.
  await page.evaluate(() => {
    const ta = document.querySelector('#inputEditor textarea');
    ta.value = '.card > .title , .card ~ .x {\n  margin : 0 auto ;\n  width : calc( 100% - 10px ) ;\n}\n'.repeat(16000);
    ta.dispatchEvent(new Event('input'));
  });
  await click(page, '#btnMinify');
  await waitStatus(page, /^Minified in /, 60000);
  expect(/% smaller\)$/.test(await status(page)), true);

  await click(page, '#btnClear');
  await click(page, '#btnMinify');
  expect(await status(page), 'Input is empty. Paste or upload some CSS first.');
  await fill(page, input, '   \n  ');
  await click(page, '#btnBeautify');
  expect(await status(page), 'Input is empty. Paste or upload some CSS first.');

  // Paste reads the clipboard into the input; Ctrl+Enter repeats the last operation (beautify).
  // On a non-secure origin (http://, not localhost) there is no Clipboard API: Paste explains
  // how to paste with the keyboard instead.
  if (await page.evaluate(() => window.isSecureContext && !!navigator.clipboard && !!navigator.clipboard.writeText)) {
    await page.evaluate(() => navigator.clipboard.writeText('a{b:c}'));
    await click(page, '#btnPaste');
    await page.waitForFunction((sel) => document.querySelector(sel).value === 'a{b:c}', input); // reading the clipboard is async
  } else {
    // (The e2e harness stubs readText with the last copied text, so either outcome is valid.)
    await click(page, '#btnPaste');
    const st = await status(page);
    expect(st === 'Pasted from clipboard' || st === 'Clipboard access was blocked. Click in the input and press Ctrl+V (\u2318V on Mac).', true, st);
    await fill(page, input, 'a{b:c}');
  }
  expect(await page.inputValue(input), 'a{b:c}');
  await page.locator(input).press('Control+Enter');
  await waitStatus(page, /^Formatted in /);
  expect(await out(page), 'a {\n  b: c\n}');
}
