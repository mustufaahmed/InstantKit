import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encode, decode, parse, MODES, UrlCodecError } from './core.js';

test('component encoding matches encodeURIComponent', () => {
  assert.equal(encode('a b&c=d/é?', 'component'), 'a%20b%26c%3Dd%2F%C3%A9%3F');
  assert.equal(encode('👋 世界'), '%F0%9F%91%8B%20%E4%B8%96%E7%95%8C');
  assert.equal(encode('مرحبا'), '%D9%85%D8%B1%D8%AD%D8%A8%D8%A7');
});

test('full URL encoding keeps reserved characters', () => {
  assert.equal(encode('https://example.com/a b?q=é&x=1#top', 'full'), 'https://example.com/a%20b?q=%C3%A9&x=1#top');
});

test('form encoding follows application/x-www-form-urlencoded', () => {
  assert.equal(encode("a b+c!'()~*", 'form'), "a+b%2Bc%21%27%28%29%7E*");
  assert.equal(decode('a+b%2Bc', 'form'), 'a b+c');
});

test('decoding is the inverse of encoding for Unicode', () => {
  const s = 'Grüße, 世界! 👋🏽 مرحبا 100% a+b=c&d';
  for (const mode of MODES) assert.equal(decode(encode(s, mode), mode), s, mode);
  assert.equal(decode('%f0%9f%91%8b'), '👋'); // lowercase hex
});

test('full mode decode keeps escapes of reserved characters (like decodeURI)', () => {
  assert.equal(decode('a%2Fb%20c%3F%C3%A9', 'full'), decodeURI('a%2Fb%20c%3F%C3%A9'));
  assert.equal(decode('a%2Fb%20c', 'component'), 'a/b c');
});

test('reports malformed escapes with position', () => {
  assert.throws(() => decode('%E0%A4%A'), (e) => e instanceof UrlCodecError && e.pos === 6 && /Malformed percent-escape '%A' at position 7/.test(e.message));
  assert.throws(() => decode('ab%ZZ'), (e) => e.pos === 2 && /'%ZZ' at position 3/.test(e.message));
  assert.throws(() => decode('100%'), /'%' at position 4/);
});

test('reports invalid UTF-8 with position', () => {
  assert.throws(() => decode('x%E0%A4'), (e) => e.pos === 1 && /Incomplete UTF-8 sequence '%E0%A4' at position 2: expected 3 bytes, found 2/.test(e.message));
  assert.throws(() => decode('%C3x'), /Incomplete UTF-8 sequence '%C3'/);
  assert.throws(() => decode('%80'), /continuation byte/);
  assert.throws(() => decode('%FF'), /can never appear/);
  assert.throws(() => decode('%C0%AF'), /can never appear/); // overlong '/'
  assert.throws(() => decode('%ED%A0%80'), /surrogate/);
  assert.throws(() => decode('%F4%90%80%80'), /above U\+10FFFF/);
  // Every case decodeURIComponent rejects is rejected too.
  for (const s of ['%E0%A4%A', '%ZZ', '%C3', '%80', '%ED%A0%80', '%F4%90%80%80', '%C0%AF', '%E0%80%80']) {
    assert.throws(() => decodeURIComponent(s), URIError);
    assert.throws(() => decode(s), UrlCodecError, s);
  }
});

test('empty and plain text', () => {
  assert.equal(encode(''), '');
  assert.equal(decode(''), '');
  assert.equal(decode('plain text'), 'plain text');
});

test('rejects unpaired surrogates when encoding', () => {
  assert.throws(() => encode('a\uD800b'), /unpaired surrogate U\+D800 at position 2/);
});

test('large input round-trips', () => {
  const s = 'ä€😀 &='.repeat(50000);
  const e = encode(s);
  assert.equal(e, encodeURIComponent(s));
  assert.equal(decode(e), s);
});

test('parses URLs into components', () => {
  const p = parse('  https://user:p%40ss@例え.jp:8080/a%20b/c?q=caf%C3%A9&x=1+2&x=3#frag%20x ');
  assert.equal(p.protocol, 'https:');
  assert.equal(p.hostname, 'xn--r8jz45g.jp');
  assert.equal(p.port, '8080');
  assert.equal(p.username, 'user');
  assert.equal(p.password, 'p@ss');
  assert.equal(p.pathname, '/a%20b/c');
  assert.equal(p.pathDecoded, '/a b/c');
  assert.deepEqual(p.params, [{ key: 'q', value: 'café' }, { key: 'x', value: '1 2' }, { key: 'x', value: '3' }]);
  assert.equal(p.hashDecoded, 'frag x');
  assert.throws(() => parse('example.com/path'), /needs a scheme/);
});
