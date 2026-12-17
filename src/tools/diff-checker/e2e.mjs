// Regression: the Code Difference Checker keeps all of its original behaviour after the migration.
import { expect, fill, status, click, waitStatus } from '../../../tests/e2e/helpers.mjs';

const L = '#leftEditor textarea';
const R = '#rightEditor textarea';
const texts = (page, sel) => page.locator(sel).allTextContents();

async function both(page, a, b) {
  await fill(page, L, a);
  await fill(page, R, b);
}

export default async function (page) {
  // Live compare: change block of 2 deletions + 3 additions -> 2 modified + 1 added.
  await both(page, 'a\nb\nc\nd\n', 'a\nB\nC\nX\nd\n');
  await waitStatus(page, /^Compared 4 lines with 5 lines/);
  expect(await status(page), 'Compared 4 lines with 5 lines: 1 addition, 0 deletions, 2 modifications');
  expect(await texts(page, '#summary .badge'), ['+1 added', '\u22120 deleted', '~2 modified', '2 unchanged']);
  expect(await page.locator('#diffOut tr.d-mod').count(), 2);
  expect(await page.locator('#diffOut tr.d-add').count(), 1);
  expect(await texts(page, '#diffOut tr.d-mod td.code mark'), ['b', 'B', 'c', 'C']);
  expect(await texts(page, '#diffOut tr.d-add td'), ['', '', '4', 'X']);

  // Copy unified diff (same format as jsdiff's createTwoFilesPatch / GNU diff -u).
  await click(page, '#btnCopy');
  await waitStatus(page, /^Unified diff copied/);
  const patch = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
  expect(patch, '===================================================================\n--- original\n+++ modified\n@@ -1,4 +1,5 @@\n a\n-b\n-c\n+B\n+C\n+X\n d\n');
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  expect(dl.suggestedFilename(), 'changes.diff');

  // Unified (inline) view.
  await page.selectOption('#optView', 'unified');
  expect(await texts(page, '#diffOut tr td.sign'), ['', '\u2212', '\u2212', '+', '+', '+', '']);
  await page.selectOption('#optView', 'split');

  // User HTML is escaped, never rendered.
  await both(page, '<b>x</b>\n<script>window.__x = 1</script>\n', '<b>y</b>\n<script>window.__x = 1</script>\n');
  await waitStatus(page, /^Compared 2 lines/);
  expect(await page.locator('#diffOut b, #diffOut script').count(), 0);
  expect((await texts(page, '#diffOut tr.d-mod td.code'))[0], '<b>x</b>');
  expect(await page.evaluate(() => window.__x), undefined);

  // Unicode intra-line highlights.
  await both(page, 'Hello 世界 😀\n', 'Hello 世间 😁\n');
  await waitStatus(page, /^Compared 1 line with 1 line/);
  expect(await texts(page, '#diffOut td.code mark.x-add'), ['间', '😁']);

  // Identical texts; CRLF vs LF; missing final newline.
  await both(page, 'same\ntext\n', 'same\ntext\n');
  await waitStatus(page, /^No differences/);
  expect(await status(page), 'No differences: the texts are identical');
  // Textareas normalise CRLF, so line endings are only visible in uploaded files.
  await page.setInputFiles('#fileLeft', { name: 'crlf.txt', mimeType: 'text/plain', buffer: Buffer.from('same\r\ntext\r\n') });
  await waitStatus(page, /^No differences in the compared lines/);
  expect((await texts(page, '#notices .notice'))[0], 'Line endings differ (original: CRLF, modified: LF); they were normalised to LF before comparing.');
  await both(page, 'x\ny', 'x\ny\n');
  await page.waitForFunction(() => /^Original text has no newline at the end/.test(document.getElementById('notices').textContent));
  expect(await status(page), 'No differences in the compared lines');

  // Ignore whitespace and case.
  await both(page, 'if (a)  \n  return B;\n', 'if (a)\nreturn b;\n');
  await waitStatus(page, /2 modifications$/);
  await page.selectOption('#optWhitespace', 'trailing');
  await waitStatus(page, /1 modification$/);
  await page.selectOption('#optWhitespace', 'leading-trailing');
  await waitStatus(page, /1 modification$/);
  await click(page, '#optCase');
  await waitStatus(page, /^No differences in the compared lines/);
  expect((await texts(page, '#notices .notice')).pop(), 'Differences exist but are hidden by the ignore options.');
  await click(page, '#btnReset');
  await waitStatus(page, /^Options reset/);
  expect(await page.locator('#optWhitespace').inputValue(), 'none');

  // Long unchanged regions fold with 3 lines of context and expand on click.
  const base = Array.from({ length: 30 }, (_, i) => 'line ' + (i + 1));
  const mod = base.slice();
  mod[14] = 'line fifteen';
  await both(page, base.join('\n') + '\n', mod.join('\n') + '\n');
  await waitStatus(page, /1 modification$/);
  expect(await texts(page, '#diffOut .fold-btn'), ['\u22ef 11 unchanged lines \u2014 show', '\u22ef 12 unchanged lines \u2014 show']);
  expect(await page.locator('#diffOut tbody tr').count(), 9);
  await click(page, '#diffOut .fold-btn >> nth=0');
  expect(await page.locator('#diffOut tbody tr').count(), 19);
  expect(await page.locator('#diffOut .fold-btn').count(), 1);

  // Swap sides.
  await click(page, '#btnSwap');
  expect(await page.locator(L).inputValue(), mod.join('\n') + '\n');
  await waitStatus(page, /1 modification$/);
  expect(await texts(page, '#diffOut tr.d-mod td.code mark.x-del'), ['fifteen']);

  // Upload a file to one side.
  await page.setInputFiles('#fileLeft', { name: 'old.txt', mimeType: 'text/plain', buffer: Buffer.from('one\ntwo\n') });
  await page.setInputFiles('#fileRight', { name: 'new.txt', mimeType: 'text/plain', buffer: Buffer.from('one\n2\nthree\n') });
  await waitStatus(page, /^Compared 2 lines with 3 lines/);
  expect(await page.locator('#leftTitle').textContent(), 'Original \u2014 old.txt');
  expect(await texts(page, '#diffOut thead th'), ['old.txt', 'new.txt']);
  const [dl2] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownload')]);
  expect(dl2.suggestedFilename(), 'new.diff');

  // One side empty.
  await fill(page, L, '');
  await waitStatus(page, /^Compared 0 lines with 3 lines: 3 additions/);

  // Large inputs: 2 x 20 000 lines (live compare is off above 200 000 chars; use Compare).
  await page.evaluate(() => {
    const a = [];
    const b = [];
    for (let i = 0; i < 20000; i++) {
      a.push('const value' + i + ' = compute(' + i + ', "' + 'x'.repeat(i % 7) + '");');
      b.push(i % 50 === 0 ? 'const value' + i + ' = compute(' + (i + 1) + ', "changed");' : a[i]);
    }
    for (const [sel, v] of [['#leftEditor textarea', a], ['#rightEditor textarea', b]]) {
      const ta = document.querySelector(sel);
      ta.value = v.join('\n') + '\n';
      ta.dispatchEvent(new Event('input'));
    }
  });
  await click(page, '#btnCompare');
  await waitStatus(page, /^Compared 20,000 lines with 20,000 lines/, 30000);
  expect((await status(page)).endsWith('0 additions, 0 deletions, 400 modifications'), true);
  // The page stays responsive and renders a bounded number of rows.
  const rows = await page.locator('#diffOut tbody tr').count();
  expect(rows <= 1500, true);
  expect(await page.locator('#btnMore').count(), 1);
  await click(page, '#btnMore');
  expect(await page.locator('#diffOut tbody tr').count() > rows, true);

  // Synchronized scrolling of the two inputs (on by default; can be turned off).
  const scrollLeft = (top) => page.evaluate((t) => { const ta = document.querySelector('#leftEditor textarea'); ta.scrollTop = t; ta.dispatchEvent(new Event('scroll')); }, top);
  const rightTop = () => page.evaluate(() => document.querySelector('#rightEditor textarea').scrollTop);
  expect(await page.locator('#optSync').isChecked(), true);
  await scrollLeft(4000);
  await page.waitForFunction(() => document.querySelector('#rightEditor textarea').scrollTop > 0);
  await click(page, '#optSync');
  await page.waitForTimeout(50);
  const before = await rightTop();
  await scrollLeft(8000);
  await page.waitForTimeout(100);
  expect(await rightTop(), before);
  await click(page, '#optSync');

  // Clear, then empty input error.
  await click(page, '#btnClear');
  expect(await page.locator(L).inputValue(), '');
  await click(page, '#btnCompare');
  expect(await status(page), 'Both inputs are empty. Paste, type or upload text on each side.');
}
