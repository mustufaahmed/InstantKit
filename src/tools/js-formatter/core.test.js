import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run as runCore, terserOptions, terserError, FormatError, loadTerser } from './core.js';

const run = async (op, text, options) => (await runCore({ tool: 'js', op, text, options: options || {} })).text;

test('JS beautify: indentation and brace styles (code is never executed)', async () => {
  const js = 'function f(a){if(a){return 1}return 2}';
  assert.equal(await run('beautify', js, { indent: '2' }), 'function f(a) {\n  if (a) {\n    return 1\n  }\n  return 2\n}');
  assert.equal((await run('beautify', js, { indent: '4', braceStyle: 'expand' })).split('\n')[1], '{');
  assert.equal(await run('beautify', 'const s="世界 👋"', { indent: '2' }), 'const s = "世界 👋"');
  assert.equal(await run('beautify', 'const s="مرحبا"', { indent: '2' }), 'const s = "مرحبا"');
  // Would throw if executed; beautifying only rearranges the text.
  assert.equal(await run('beautify', 'throw new Error("boom")', { indent: '2' }), 'throw new Error("boom")');
});

test('Terser options and syntax errors', async () => {
  const T = await loadTerser();
  const src = '/*! lic */ function add(first, second){ return first + second }\nconsole.log(add(1,2))';
  assert.equal((await T.minify(src, terserOptions({}))).code, '/*! lic */function add(d,n){return d+n}console.log(add(1,2));');
  assert.equal((await T.minify(src, terserOptions({ mangle: false, keepLicense: false }))).code,
    'function add(first,second){return first+second}console.log(add(1,2));');
  assert.equal((await T.minify('export const a = 1 + 2;', terserOptions({ module: true }))).code, 'export const a=3;');
  await assert.rejects(T.minify('var a = ;\nfoo(', terserOptions({})).catch((e) => { throw terserError(e, 'var a = ;\nfoo('); }), (e) => {
    assert.equal(e.message, 'Syntax error: Unexpected token: punc (;) (line 1, column 9)');
    assert.equal(e.line, 1);
    assert.equal(e.pos, 8);
    return true;
  });
});

test('JS minify via run(): options, Unicode and errors with line/column', async () => {
  const src = '/*! lic */ function add(first, second){ return first + second }\nconsole.log(add(1,2), "世界 👋")';
  assert.equal(await run('minify', src, {}), '/*! lic */function add(d,n){return d+n}console.log(add(1,2),"世界 👋");');
  assert.equal(await run('minify', 'import x from "y";\nexport const total = x + 1 + 2;', { module: true }), 'import o from"y";export const total=o+1+2;');
  assert.equal(await run('minify', 'var a = 1 + 2; foo(a)', { compress: false, mangle: false }), 'var a=1+2;foo(a);');
  await assert.rejects(run('minify', 'let ok = 1;\nvar a = ;', {}), (e) => {
    assert.ok(e instanceof FormatError);
    assert.equal(e.message, 'Syntax error: Unexpected token: punc (;) (line 2, column 9)');
    assert.equal(e.line, 2);
    assert.equal(e.pos, 20);
    return true;
  });
});

test('terserError without a position keeps the message', () => {
  const e = terserError(new Error('boom'), 'x');
  assert.equal(e.message, 'boom');
  assert.equal(e.line, undefined);
});

test('JS: empty input, load and unknown operations', async () => {
  assert.equal(await run('beautify', '', {}), '');
  assert.equal(await run('minify', '// only a comment', {}), '');
  assert.deepEqual(await runCore({ op: 'load' }), { loaded: true });
  assert.deepEqual(await runCore({ op: 'load-minify' }), { loaded: true });
  await assert.rejects(runCore({ op: 'nope', text: 'x' }), /Unknown operation js:nope/);
});

test('JS: large input', async () => {
  const src = 'function f(a,b){if(a>b){return a-b}else{return [a,b].map(function(x){return x*2})}}\n'.repeat(2000);
  const pretty = await run('beautify', src, { indent: '2' });
  assert.equal(pretty.split('function f(a, b) {').length - 1, 2000);
  const min = await run('minify', pretty, {});
  assert.ok(min.length < pretty.length);
});
