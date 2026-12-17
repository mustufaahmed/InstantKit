import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Diff from '../../../vendor/diff.js';
import * as DC from './core.js';

const cmp = (a, b, opts) => DC.compare(a, b, opts || {}, Diff);
const kinds = (r) => r.rows.map((x) => x.t + (x.a || '-') + ':' + (x.b || '-')).join(' ');

test('splitLines normalises CRLF and tracks the final newline', () => {
  assert.deepEqual(DC.splitLines('a\r\nb\r\n'), { lines: ['a', 'b'], crlf: 2, finalNewline: true, text: 'a\nb\n' });
  assert.deepEqual(DC.splitLines('a\nb'), { lines: ['a', 'b'], crlf: 0, finalNewline: false, text: 'a\nb' });
  assert.deepEqual(DC.splitLines(''), { lines: [], crlf: 0, finalNewline: false, text: '' });
  assert.deepEqual(DC.splitLines('\n').lines, ['']);
});

test('identical inputs: no differences', () => {
  const r = cmp('a\nb\nc\n', 'a\nb\nc\n');
  assert.deepEqual(r.stats, { added: 0, deleted: 0, modified: 0, unchanged: 3 });
  assert.equal(r.info.identical, true);
  assert.equal(r.info.noLineChanges, true);
});

test('pairs deletions with additions in order; leftovers stay pure', () => {
  // Change block: 2 deletions (b, c) + 3 additions (B, C, X) -> 2 modified + 1 added.
  const r = cmp('a\nb\nc\nd\n', 'a\nB\nC\nX\nd\n');
  assert.equal(kinds(r), 'eq1:1 mod2:2 mod3:3 add-:4 eq4:5');
  assert.deepEqual(r.stats, { added: 1, deleted: 0, modified: 2, unchanged: 2 });
  // 3 deletions + 1 addition -> 1 modified + 2 deleted.
  const r2 = cmp('a\nb\nc\nd\ne\n', 'a\nX\ne\n');
  assert.equal(kinds(r2), 'eq1:1 mod2:2 del3:- del4:- eq5:3');
  assert.deepEqual(r2.stats, { added: 0, deleted: 2, modified: 1, unchanged: 2 });
  // Pure insertion and pure deletion blocks are never paired.
  assert.equal(kinds(cmp('a\nc\n', 'a\nb\nc\n')), 'eq1:1 add-:2 eq2:3');
  assert.equal(kinds(cmp('a\nb\nc\n', 'a\nc\n')), 'eq1:1 del2:- eq3:2');
});

test('modified rows carry word-level highlights', () => {
  const r = cmp('const x = 1;\n', 'const y = 1;\n');
  assert.equal(r.rows[0].t, 'mod');
  assert.deepEqual(r.rows[0].ls, [[0, 'const '], [1, 'x'], [0, ' = 1;']]);
  assert.deepEqual(r.rows[0].rs, [[0, 'const '], [1, 'y'], [0, ' = 1;']]);
  // Unicode (CJK and astral emoji) is kept intact.
  const u = cmp('Hello 世界 😀\n', 'Hello 世间 😁\n');
  assert.equal(u.rows[0].ls.map((s) => s[1]).join(''), 'Hello 世界 😀');
  assert.equal(u.rows[0].rs.map((s) => s[1]).join(''), 'Hello 世间 😁');
  assert.deepEqual(u.rows[0].rs.filter((s) => s[0]).map((s) => s[1]), ['间', '😁']);
  // Very long lines skip highlighting.
  const long = cmp('x'.repeat(3000), 'y'.repeat(3000));
  assert.equal(long.rows[0].ls, null);
});

test('one side empty', () => {
  const r = cmp('', 'a\nb\n');
  assert.equal(kinds(r), 'add-:1 add-:2');
  assert.deepEqual(r.stats, { added: 2, deleted: 0, modified: 0, unchanged: 0 });
  assert.equal(kinds(cmp('a\nb', '')), 'del1:- del2:-');
  assert.deepEqual(cmp('', '').rows, []);
});

test('ignore options', () => {
  assert.equal(cmp('a  \nb\n', 'a\nb\n').stats.modified, 1);
  assert.equal(cmp('a  \nb\n', 'a\nb\n', { ignoreWhitespace: 'trailing' }).stats.modified, 0);
  assert.equal(cmp('  a\n', 'a\n', { ignoreWhitespace: 'trailing' }).stats.modified, 1);
  assert.equal(cmp('  a\n', 'a  \n', { ignoreWhitespace: 'leading-trailing' }).stats.modified, 0);
  assert.equal(cmp('f(a, b)\n', 'f( a,b )\n', { ignoreWhitespace: 'leading-trailing' }).stats.modified, 1);
  assert.equal(cmp('f(a, b)\n', 'f( a,b )\n', { ignoreWhitespace: 'all' }).stats.modified, 0);
  assert.equal(cmp('SELECT\n', 'select\n').stats.modified, 1);
  assert.equal(cmp('SELECT\n', 'select\n', { ignoreCase: true }).stats.unchanged, 1);
  // Unchanged rows keep the original text of each side.
  const r = cmp('A\n', 'a\n', { ignoreCase: true });
  assert.deepEqual([r.rows[0].l, r.rows[0].r], ['A', 'a']);
});

test('CRLF vs LF and missing final newline are not line changes', () => {
  const r = cmp('a\r\nb\r\n', 'a\nb\n');
  assert.equal(r.info.noLineChanges, true);
  assert.equal(r.info.crlfA, 2);
  assert.equal(r.info.crlfB, 0);
  assert.equal(r.info.identical, false);
  const n = cmp('a\nb', 'a\nb\n');
  assert.equal(n.info.noLineChanges, true);
  assert.equal(n.info.identical, false);
  assert.equal(n.info.finalNewlineA, false);
});

test('moved and duplicated lines produce a valid diff', () => {
  const a = '}\n}\nfoo\n}\nbar\n}\n';
  const b = '}\nbar\n}\n}\nfoo\n}\n';
  const r = cmp(a, b);
  const left = r.rows.filter((x) => x.t !== 'add').map((x) => x.l);
  const right = r.rows.filter((x) => x.t !== 'del').map((x) => x.r);
  assert.deepEqual(left, a.split('\n').slice(0, -1));
  assert.deepEqual(right, b.split('\n').slice(0, -1));
});

function randomText(n, seed, vocab) {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const out = [];
  for (let i = 0; i < n; i++) out.push(vocab ? 'w' + Math.floor(rnd() * vocab) : 'line ' + i + ' ' + Math.floor(rnd() * 1000));
  return { lines: out, rnd };
}

test('rows always reconstruct both inputs (randomised)', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { lines, rnd } = randomText(60, seed, seed % 2 ? 8 : 0);
    const b = lines.filter(() => rnd() > 0.2).map((l) => (rnd() > 0.85 ? l + ' changed' : l));
    for (let k = 0; k < 5; k++) b.splice(Math.floor(rnd() * b.length), 0, 'new ' + k);
    const ta = lines.join('\n') + '\n';
    const tb = b.join('\n') + '\n';
    const r = cmp(ta, tb);
    assert.deepEqual(r.rows.filter((x) => x.t !== 'add').map((x) => x.l), lines);
    assert.deepEqual(r.rows.filter((x) => x.t !== 'del').map((x) => x.r), b);
    // Line numbers are consecutive on each side.
    assert.deepEqual(r.rows.filter((x) => x.a).map((x) => x.a), lines.map((_, i) => i + 1));
    assert.deepEqual(r.rows.filter((x) => x.b).map((x) => x.b), b.map((_, i) => i + 1));
    const s = r.stats;
    assert.equal(s.unchanged + s.modified + s.deleted, lines.length);
    assert.equal(s.unchanged + s.modified + s.added, b.length);
  }
});

test('unified patch matches jsdiff createTwoFilesPatch on simple cases', () => {
  const cases = [
    ['a\nb\nc\n', 'a\nB\nc\nd'],
    ['', 'x\n'],
    ['x', 'x\n'],
    ['x\n', ''],
    ['a\n', 'a\n'],
    ['1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n', '1\n2\nX\n4\n5\n6\n7\n8\nY\n10\n'],
  ];
  for (const [a, b] of cases) {
    assert.equal(DC.unifiedPatch(a, b, 'original', 'modified', Diff), Diff.createTwoFilesPatch('original', 'modified', a, b), JSON.stringify([a, b]));
  }
});

test('unified patch hunks follow GNU diff -u (3 lines of context)', () => {
  // Reference: GNU diffutils 3.12 `diff -u` output for these inputs. (jsdiff 9 adds a 4th context
  // line when two hunks are 9 lines apart; GNU keeps them separate with exactly 3.)
  const a = '1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n13\n14\n15\n';
  const b = '1\n2\nX\n4\n5\n6\n7\n8\n9\n10\n11\n12\nY\n14\n15\n';
  const body = DC.unifiedPatch(a, b, 'original', 'modified', Diff).split('\n').slice(3).join('\n');
  assert.equal(body, '@@ -1,6 +1,6 @@\n 1\n 2\n-3\n+X\n 4\n 5\n 6\n@@ -10,6 +10,6 @@\n 10\n 11\n 12\n-13\n+Y\n 14\n 15\n');
  assert.equal(Diff.applyPatch(a, DC.unifiedPatch(a, b, 'original', 'modified', Diff)), b);
});

test('unified patch applies cleanly (randomised, incl. CRLF-free and no final newline)', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { lines, rnd } = randomText(80, seed, seed % 3 ? 0 : 6);
    const b = lines.filter(() => rnd() > 0.15).map((l) => (rnd() > 0.9 ? l.toUpperCase() : l));
    b.splice(Math.floor(rnd() * b.length), 0, 'inserted');
    const ta = lines.join('\n') + (seed % 4 ? '\n' : '');
    const tb = b.join('\n') + (seed % 5 ? '\n' : '');
    const patch = DC.unifiedPatch(ta, tb, 'original', 'modified', Diff);
    assert.equal(Diff.applyPatch(ta, patch), tb, 'seed ' + seed);
  }
});

test('large inputs (2 x 20 000 lines) compare quickly', () => {
  const { lines, rnd } = randomText(20000, 7);
  const b = lines.map((l, i) => (i % 10 === 0 ? 'changed ' + i : l));
  b.splice(500, 0, 'inserted line');
  let t0 = Date.now();
  const r = cmp(lines.join('\n'), b.join('\n'));
  const ms = Date.now() - t0;
  assert.equal(r.stats.modified, 2000);
  assert.equal(r.stats.added, 1);
  assert.ok(ms < 3000, 'similar inputs took ' + ms + ' ms');
  // Completely different inputs.
  const c = lines.map(() => 'other ' + Math.floor(rnd() * 1e9));
  t0 = Date.now();
  const r2 = cmp(lines.join('\n'), c.join('\n'));
  assert.equal(r2.stats.modified, 20000);
  assert.ok(Date.now() - t0 < 4000, 'different inputs took ' + (Date.now() - t0) + ' ms');
  // Many duplicate lines (no unique anchors).
  const d1 = randomText(20000, 3, 5).lines;
  const d2 = randomText(20000, 4, 5).lines;
  t0 = Date.now();
  const r3 = cmp(d1.join('\n'), d2.join('\n'));
  assert.ok(Date.now() - t0 < 5000, 'duplicate-heavy inputs took ' + (Date.now() - t0) + ' ms');
  assert.deepEqual(r3.rows.filter((x) => x.t !== 'add').map((x) => x.l), d1);
  t0 = Date.now();
  const p = DC.unifiedPatch(lines.join('\n'), b.join('\n'), 'o', 'm', Diff);
  assert.ok(Date.now() - t0 < 3000);
  assert.equal(Diff.applyPatch(lines.join('\n'), p), b.join('\n'));
});

test('handle() dispatches compare and patch', () => {
  assert.equal(DC.handle({ op: 'compare', a: 'a', b: 'b', opts: {} }, Diff).stats.modified, 1);
  assert.match(DC.handle({ op: 'patch', a: 'a\n', b: 'b\n' }, Diff), /^={67}\n--- original\n\+\+\+ modified\n@@ -1,1 \+1,1 @@\n-a\n\+b\n$/);
});
