import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FormatError, posFromLineCol, indentOptions, beautifyOptions } from './core.js';

test('posFromLineCol maps 1-based line/column to an offset', () => {
  assert.equal(posFromLineCol('ab\ncd\nef', 1, 1), 0);
  assert.equal(posFromLineCol('ab\ncd\nef', 3, 2), 7);
  assert.equal(posFromLineCol('ab', 9, 1), 2);
  assert.equal(posFromLineCol('', 1, 5), 0);
  assert.equal(posFromLineCol('世界\n👋x', 2, 3), 5); // UTF-16 offsets, like the textarea
});

test('indentOptions: tabs, spaces and fallback', () => {
  assert.deepEqual(indentOptions('tab'), { indent_size: 1, indent_char: '\t', indent_with_tabs: true });
  assert.deepEqual(indentOptions('4'), { indent_size: 4, indent_char: ' ', indent_with_tabs: false });
  assert.equal(indentOptions(undefined).indent_size, 2);
  assert.equal(indentOptions('nope').indent_size, 2);
});

test('beautifyOptions: common js-beautify settings', () => {
  const o = beautifyOptions({ indent: '2', wrap: '80' });
  assert.equal(o.wrap_line_length, 80);
  assert.equal(o.end_with_newline, false);
  assert.equal(o.eol, '\n');
  assert.equal(beautifyOptions({}).wrap_line_length, 0);
});

test('FormatError carries position', () => {
  const e = new FormatError('x', 2, 3, 4);
  assert.ok(e instanceof Error);
  assert.equal(String(e), 'FormatError: x');
  assert.deepEqual([e.line, e.col, e.pos], [2, 3, 4]);
});
