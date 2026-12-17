import { expect, fill, out, status, click, waitStatus } from '../../../tests/e2e/helpers.mjs';

// Regression: the JavaScript Formatter keeps all of its original behaviour after the migration.
export default async function (page) {
  const input = '#inputEditor textarea';
  // Would change the page title if it were ever executed.
  const js = '/*! lic */\nfunction add(first, second){ document.title = "pwned"; return first + second }\nconsole.log(add(1, 2), "世界 👋")';
  await fill(page, input, js);
  await click(page, '#btnBeautify');
  await waitStatus(page, /^Formatted in /);
  expect(await out(page),
    '/*! lic */\nfunction add(first, second) {\n  document.title = "pwned";\n  return first + second\n}\nconsole.log(add(1, 2), "世界 👋")');

  await click(page, '#btnMinify');
  await waitStatus(page, /^Minified in /, 30000);
  expect(await out(page), '/*! lic */\nfunction add(d,n){return document.title="pwned",d+n}console.log(add(1,2),"世界 👋");');
  expect((await page.title()).startsWith('JavaScript Formatter'), true);

  // Minify options re-run the minifier.
  await click(page, '#optMangle');
  await page.waitForFunction(() => document.querySelector('#outputEditor textarea').value.includes('function add(first,second)'));
  await click(page, '#optKeepLicense');
  await page.waitForFunction(() => document.querySelector('#outputEditor textarea').value.startsWith('function add('));
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  expect(dl.suggestedFilename(), 'minified.js');
  await click(page, '#btnReset');
  expect(await page.isChecked('#optMangle'), true);
  expect(await page.isChecked('#optKeepLicense'), true);
  await page.waitForFunction(() => document.querySelector('#outputEditor textarea').value.startsWith('/*! lic */\nfunction add(d,n)'));

  // ES modules.
  await click(page, '#optModule');
  await fill(page, input, 'import x from "y";\nexport const total = x + 1 + 2;');
  await click(page, '#btnMinify');
  await waitStatus(page, /^Minified in /, 30000);
  expect(await out(page), 'import o from"y";export const total=o+1+2;');

  // Syntax error with line and column, line marked in the gutter.
  await fill(page, input, 'let ok = 1;\nvar a = ;');
  await click(page, '#btnMinify');
  expect(await waitStatus(page, /^Cannot minify/, 30000),
    'Cannot minify JavaScript: Syntax error: Unexpected token: punc (;) (line 2, column 9)');
  expect(await page.locator('#inputEditor .gutter .err').textContent(), '2');

  // Large input (~1 MB) in the background worker.
  await page.evaluate(() => {
    const ta = document.querySelector('#inputEditor textarea');
    ta.value = 'function f(a,b){if(a>b){return a-b}else{return [a,b].map(function(x){return x*2})}}\n'.repeat(12000);
    ta.dispatchEvent(new Event('input'));
  });
  await click(page, '#btnBeautify');
  await waitStatus(page, /^Formatted in /, 60000);

  await click(page, '#btnClear');
  await click(page, '#btnMinify');
  expect(await status(page), 'Input is empty. Paste or upload some JavaScript first.');

  // Ctrl+Enter repeats the last operation (minify); leave a small document for the generic checks.
  await page.locator('#optModule').uncheck();
  await fill(page, input, 'function a(){return 1+2}');
  await page.locator(input).press('Control+Enter');
  await waitStatus(page, /^Minified in /, 30000);
  expect(await out(page), 'function a(){return 3}');
}
