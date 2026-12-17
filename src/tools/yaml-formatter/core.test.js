import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Y from './core.js';

test('formats with 2 or 4 spaces and keeps comments', () => {
  const src = '# top comment\na:   1   # trailing\nb:\n - x\n - y\n';
  assert.equal(Y.format(src, { indent: 2 }).text, '# top comment\na: 1 # trailing\nb:\n  - x\n  - y\n');
  assert.equal(Y.format(src, { indent: 4 }).text, '# top comment\na: 1 # trailing\nb:\n    - x\n    - y\n');
});

test('keeps every document of a multi-document stream', () => {
  const r = Y.format('a: 1\n---\nb:   2\n---\n- c\n', { indent: 2 });
  assert.equal(r.text, 'a: 1\n---\nb: 2\n---\n- c\n');
  assert.equal(r.docs, 3);
  assert.equal(Y.format('---\na: 1\n...\nb: 2\n').text, '---\na: 1\n...\nb: 2\n');
});

test('does not fold long lines and keeps anchors, aliases, tags and Unicode', () => {
  const long = 'key: ' + 'word '.repeat(40).trim() + '\n';
  assert.equal(Y.format(long).text, long);
  const src = 'base: &b {x: 1}\nuse: *b\nt: !!str 123\nname: "Grüße 世界 👋"\n';
  const out = Y.format(src).text;
  assert.match(out, /&b/);
  assert.match(out, /\*b/);
  assert.match(out, /!!str "123"/);
  assert.match(out, /Grüße 世界 👋/);
});

test('empty and comment-only input', () => {
  assert.equal(Y.format('').text, '');
  assert.equal(Y.format('# only\n# comments\n').text, '# only\n# comments\n');
  assert.equal(Y.validate('').valid, true);
  assert.throws(() => Y.toJSON('# nothing\n'), /no documents/);
});

test('reports every error with line and column', () => {
  const v = Y.validate('a: [1, 2\nb: : c\n');
  assert.equal(v.valid, false);
  assert.ok(v.errors.length >= 2);
  assert.equal(v.errors[0].line, 2);
  assert.equal(v.errors[0].col, 1);
  assert.match(v.errors[0].message, /Flow sequence/);
  assert.ok(!/at line/.test(v.errors[0].message));
  assert.ok(v.errors[1].context.includes('^'));
  assert.throws(() => Y.format('a: [1, 2\nb: : c\n'), (e) => e instanceof Y.YamlError && /line 2, column 1\) — and \d+ more error/.test(e.message));
});

test('duplicate keys and tabs are errors', () => {
  const d = Y.validate('a: 1\na: 2\n');
  assert.equal(d.errors[0].code, 'DUPLICATE_KEY');
  assert.equal(d.errors[0].line, 2);
  assert.equal(d.errors[0].pos, 5);
  assert.equal(Y.validate('\tx: 1\n').errors[0].message, 'Tabs are not allowed as indentation');
  const nested = Y.validate('top:\n  k: 1\n  other: 2\n  k: 3\nk: 4\n');
  assert.equal(nested.errors.length, 1);
  assert.deepEqual([nested.errors[0].line, nested.errors[0].col], [4, 3]);
  assert.equal(nested.errors[0].context, '  k: 3\n  ^');
  assert.equal(Y.validate('1: a\n0x1: b\n').errors[0].code, 'DUPLICATE_KEY'); // same resolved value
  assert.equal(Y.validate('1: a\n"1": b\n').valid, true); // number vs string
  assert.equal(Y.validate('{a: 1, a: 2}').errors[0].col, 8);
});

test('unresolved tags are warnings', () => {
  const v = Y.validate('a: !foo 1\n');
  assert.equal(v.valid, true);
  assert.equal(v.warnings[0].code, 'TAG_RESOLVE_FAILED');
  assert.equal(v.warnings[0].line, 1);
  assert.equal(v.warnings[0].col, 4);
});

test('errors in a later document report the document number', () => {
  const v = Y.validate('a: 1\n---\nb: 1\nb: 2\n');
  assert.equal(v.errors[0].doc, 2);
  assert.equal(v.errors[0].line, 4);
});

test('converts YAML to JSON', () => {
  assert.equal(Y.toJSON('a: 1\nb: [x, true, null, 1.5]\nc: {d: "é"}\n', { indent: 2 }).text,
    '{\n  "a": 1,\n  "b": [\n    "x",\n    true,\n    null,\n    1.5\n  ],\n  "c": {\n    "d": "é"\n  }\n}');
  assert.equal(Y.toJSON('a: 1\n---\nb: 2\n', { indent: 0 }).text, '[{"a":1},{"b":2}]');
  assert.equal(Y.toJSON('x: &a [1]\ny: *a\n', { indent: 0 }).text, '{"x":[1],"y":[1]}');
  const inf = Y.toJSON('a: .inf\n', { indent: 0 });
  assert.equal(inf.text, '{"a":null}');
  assert.match(inf.notes[0], /non-finite/);
  assert.equal(Y.toJSON('0x1F\n').text, '31');
});

test('JSON conversion guards against alias bombs and cycles', () => {
  const bomb = 'a: &a ["x","x"]\nb: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]\nc: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]\nd: &d [*c,*c,*c,*c,*c,*c,*c,*c,*c]\ne: &e [*d,*d,*d,*d,*d,*d,*d,*d,*d]\n';
  assert.throws(() => Y.toJSON(bomb), /Excessive alias count/);
  assert.throws(() => Y.toJSON('a: &x [*x]\n'), /circular/);
});

test('handles large input quickly (one mapping with 20 000 keys)', () => {
  let src = '';
  for (let i = 0; i < 20000; i++) src += 'item' + i + ':\n   name: "n' + i + ' ✓"\n   tags: [a, b]\n';
  const t0 = Date.now();
  const out = Y.format(src, { indent: 2 }).text;
  assert.ok(Date.now() - t0 < 10000, 'took ' + (Date.now() - t0) + ' ms');
  assert.equal(Y.validate(src + 'item5:\n  x: 1\n').errors[0].line, 60001);
  assert.equal(out.split('\n').length, 60001);
  assert.ok(out.startsWith('item0:\n  name: "n0 ✓"\n  tags: [ a, b ]\n'));
});

test('Arabic, CJK and emoji survive formatting and conversion', () => {
  const src = 'ar:   "مرحبا بالعالم"\ncjk: 日本語\nemoji: 👋🏽\n';
  assert.equal(Y.format(src).text, 'ar: "مرحبا بالعالم"\ncjk: 日本語\nemoji: 👋🏽\n');
  assert.equal(Y.toJSON(src, { indent: 0 }).text, '{"ar":"مرحبا بالعالم","cjk":"日本語","emoji":"👋🏽"}');
});

test('run() returns YAML errors as data for the worker', () => {
  const r = Y.run({ op: 'format', text: 'a: 1\na: 2\n', indent: 2 });
  assert.equal(r.failed.issues[0].code, 'DUPLICATE_KEY');
  assert.equal(r.failed.message, 'Map keys must be unique (line 2, column 1)');
  assert.equal(Y.run({ op: 'validate', text: 'a: 1\n' }).valid, true);
  assert.equal(Y.run({ op: 'json', text: 'a: 1\n', indent: 0 }).text, '{"a":1}');
});
