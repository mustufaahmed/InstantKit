import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run as runCore, FormatError, sqlError } from './core.js';

const run = async (text, options) => (await runCore({ tool: 'sql', op: 'beautify', text, options: options || {} })).text;

test('SQL: formats with 2 spaces, 4 spaces and tabs; keyword case', async () => {
  const sql = 'select a, b from t where x = 1 and y in (1,2)';
  assert.equal(await run(sql, { indent: '2', keywordCase: 'upper' }),
    'SELECT\n  a,\n  b\nFROM\n  t\nWHERE\n  x = 1\n  AND y IN (1, 2)');
  assert.equal((await run(sql, { indent: '4', keywordCase: 'upper' })).split('\n')[1], '    a,');
  assert.equal((await run(sql, { indent: 'tab', keywordCase: 'upper' })).split('\n')[1], '\ta,');
  assert.equal(await run('SELECT a FROM t', { indent: '2', keywordCase: 'lower' }), 'select\n  a\nfrom\n  t');
  assert.equal(await run('Select a From t', { indent: '2', keywordCase: 'preserve' }), 'Select\n  a\nFrom\n  t');
});

test('SQL: dialects, multiple statements and Unicode', async () => {
  assert.equal(await run('select `naïve 名前` from t', { language: 'mysql', indent: '2', keywordCase: 'upper' }),
    'SELECT\n  `naïve 名前`\nFROM\n  t');
  assert.equal(await run('select [x] from t', { language: 'tsql', indent: '2', keywordCase: 'upper' }), 'SELECT\n  [x]\nFROM\n  t');
  assert.equal(await run('select 1; select 2;', { indent: '2', keywordCase: 'upper' }), 'SELECT\n  1;\n\nSELECT\n  2;');
  // Unknown dialect falls back to standard SQL instead of failing.
  assert.equal(await run('select 1', { language: 'nope', indent: '2' }), 'select\n  1');
  // Arabic and emoji in string literals are kept.
  assert.equal(await run("select 'مرحبا 👋' as x", { indent: '2', keywordCase: 'upper' }), "SELECT\n  'مرحبا 👋' AS x");
});

test('SQL: parse errors carry line, column and offset', async () => {
  await assert.rejects(run('SELECT a\nFROM (x', { indent: '2' }), (e) => {
    assert.ok(e instanceof FormatError);
    assert.equal(e.message, 'Unexpected end of input (line 2, column 8)');
    assert.equal(e.line, 2);
    assert.equal(e.col, 8);
    assert.equal(e.pos, 16);
    return true;
  });
  await assert.rejects(run('select "abc', { indent: '2' }), /^FormatError: Unexpected ""abc" \(line 1, column 8\)$/);
});

test('SQL: sqlError keeps unrecognised messages (without the trailing dot)', () => {
  const e = sqlError(new Error('Something odd.\nmore'), 'x');
  assert.equal(e.message, 'Something odd');
  assert.equal(e.line, undefined);
});

test('SQL: empty input, load and unknown operations', async () => {
  assert.equal(await run('', { indent: '2' }), '');
  assert.deepEqual(await runCore({ op: 'load' }), { loaded: true });
  await assert.rejects(runCore({ op: 'minify', text: 'select 1' }), /Unknown operation sql:minify/);
});

test('SQL: large input', async () => {
  const sql = 'select id, name, email from users where id = 1 and active = true;\n'.repeat(3000);
  const out = await run(sql, { indent: '2', keywordCase: 'upper' });
  assert.equal(out.split('SELECT').length - 1, 3000);
  assert.ok(out.startsWith('SELECT\n  id,\n  name,\n  email\nFROM\n  users\nWHERE\n  id = 1\n  AND active = TRUE;'));
});
