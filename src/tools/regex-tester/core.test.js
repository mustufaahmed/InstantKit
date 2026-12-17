import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import * as R from './core.js';

test('detects supported flags', () => {
  const f = R.supportedFlags();
  ['g', 'i', 'm', 's', 'u', 'y', 'd'].forEach((x) => assert.ok(f.includes(x)));
  assert.equal(R.normalizeFlags('yigx'), 'giy');
});

test('global matching lists every match with positions and groups', () => {
  const r = R.findMatches('(\\d{4})-(\\d{2})', 'g', 'a 2024-01 b 1999-12');
  assert.equal(r.matches.length, 2);
  assert.deepEqual(r.matches.map((m) => [m.index, m.end, m.text]), [[2, 9, '2024-01'], [12, 19, '1999-12']]);
  assert.deepEqual(r.matches[1].groups.map((g) => g.value), ['1999', '12']);
  assert.equal(r.groupCount, 2);
});

test('without g only the first match is returned (like exec)', () => {
  const r = R.findMatches('a', '', 'aaa');
  assert.equal(r.matches.length, 1);
  assert.equal(r.matches[0].index, 0);
});

test('named groups and undefined groups', () => {
  const r = R.findMatches('(?<y>\\d{4})(?:-(?<m>\\d\\d))?', 'g', '2024 2025-06');
  assert.deepEqual(r.groupNames, ['y', 'm']);
  assert.deepEqual(r.matches[0].named, [{ name: 'y', value: '2024' }, { name: 'm', value: null }]);
  assert.equal(r.matches[0].groups[1].value, null);
  assert.equal(r.matches[1].named[1].value, '06');
});

test('d flag adds group indices', () => {
  const r = R.findMatches('b(c)', 'gd', 'abcd');
  assert.deepEqual([r.matches[0].groups[0].start, r.matches[0].groups[0].end], [2, 3]);
});

test('zero-length matches do not loop forever and respect surrogate pairs', () => {
  assert.equal(R.findMatches('', 'g', 'abc').matches.length, 4); // same as 'abc'.match(/(?:)/g).length
  assert.equal(R.findMatches('', 'gu', '😀😀').matches.length, 3);
  assert.equal(R.findMatches('', 'g', '😀😀').matches.length, 5);
  assert.equal(R.findMatches('x*', 'g', 'axxb').matches.map((m) => m.text).join('|'), '|xx||'); // matches 'axxb'.match(/x*/g)
});

test('sticky flag stops at the first gap', () => {
  assert.equal(R.findMatches('a', 'gy', 'aab').matches.length, 2);
  assert.equal(R.findMatches('a', 'gy', 'baa').matches.length, 0);
});

test('case-insensitive, multiline and dotAll flags', () => {
  assert.equal(R.findMatches('^b.', 'gim', 'a\nB\nbc').matches.map((m) => m.text).join(','), 'bc');
  assert.equal(R.findMatches('a.b', 's', 'a\nb').matches.length, 1);
  assert.equal(R.findMatches('a.b', '', 'a\nb').matches.length, 0);
});

test('Unicode matching', () => {
  assert.equal(R.findMatches('\\p{Script=Han}+', 'gu', 'abc 世界 def').matches[0].text, '世界');
  assert.equal(R.findMatches('.', 'gu', '👋').matches.length, 1);
  assert.equal(R.findMatches('.', 'g', '👋').matches.length, 2);
});

test('invalid patterns throw SyntaxError', () => {
  assert.throws(() => R.findMatches('(a', 'g', 'a'), SyntaxError);
  assert.throws(() => R.findMatches('a', 'uv', 'a'), SyntaxError);
});

test('caps the number of matches', () => {
  const r = R.findMatches('a', 'g', 'a'.repeat(20000), { limit: 10000 });
  assert.equal(r.matches.length, 10000);
  assert.equal(r.truncated, true);
});

test('replacement uses native $ patterns', () => {
  assert.equal(R.replace('(\\w+) (\\w+)', '', 'John Smith', '$2, $1'), 'Smith, John');
  assert.equal(R.replace('(?<y>\\d{4})-(?<m>\\d\\d)', 'g', '2024-01 2025-02', '$<m>/$<y>'), '01/2024 02/2025');
  assert.equal(R.replace('a', '', 'aaa', 'b'), 'baa');
  assert.equal(R.replace('a', 'g', 'aaa', '[$&]'), '[a][a][a]');
  const r = R.run({ pattern: 'o', flags: 'g', text: 'foo', replacement: '0' });
  assert.equal(r.replaced, 'f00');
  assert.equal(r.matches.length, 2);
});

test('worker source is self-contained and answers requests', () => {
  const posted = [];
  const fakeSelf = { postMessage: (m) => posted.push(m) };
  // Run the generated worker script in a separate context with a stand-in for the worker global scope.
  vm.runInNewContext(R.workerSource(), { self: fakeSelf });
  fakeSelf.onmessage({ data: { id: 1, payload: { pattern: '(o)', flags: 'g', text: 'foo', replacement: '0' } } });
  fakeSelf.onmessage({ data: { id: 2, payload: { pattern: '(', flags: '', text: '' } } });
  assert.equal(posted[0].id, 1);
  assert.equal(posted[0].result.matches.length, 2);
  assert.equal(posted[0].result.replaced, 'f00');
  assert.equal(posted[1].error.name, 'SyntaxError');
});

test('Arabic text and an empty test string', () => {
  const r = R.findMatches('\\p{Script=Arabic}+', 'gu', 'hello مرحبا بالعالم');
  assert.deepEqual(r.matches.map((m) => m.text), ['مرحبا', 'بالعالم']);
  assert.equal(R.findMatches('a', 'g', '').matches.length, 0);
  assert.equal(R.findMatches('(a)(?<n>b)', 'g', '').groupCount, 2);
});

test('the worker source does not depend on the module scope', () => {
  const src = R.workerSource();
  assert.ok(!/\bimport\b|\bexport\b|require\(/.test(src));
});
