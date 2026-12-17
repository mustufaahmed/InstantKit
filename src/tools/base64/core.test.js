import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encode, decode, decodeToBytes, Base64Error } from './core.js';

test('encodes ASCII and Unicode text as UTF-8 Base64', () => {
  assert.equal(encode('Hello'), 'SGVsbG8=');
  assert.equal(encode('世界'), '5LiW55WM');
  assert.equal(encode('👋'), '8J+Riw==');
  assert.equal(encode(''), '');
});

test('encodes and decodes Arabic text', () => {
  assert.equal(encode('مرحبا'), '2YXYsdit2KjYpw==');
  assert.equal(decode('2YXYsdit2KjYpw=='), 'مرحبا');
});

test('URL-safe alphabet, padding and wrapping options', () => {
  assert.equal(encode('👋', { urlSafe: true }), '8J-Riw==');
  assert.equal(encode('👋', { urlSafe: true, padding: false }), '8J-Riw');
  const long = encode('x'.repeat(100), { wrap: 76 });
  assert.ok(long.split('\n').every((l) => l.length <= 76));
  assert.equal(long.split('\n')[0].length, 76);
});

test('decodes both alphabets, missing padding and whitespace', () => {
  assert.equal(decode('SGVsbG8='), 'Hello');
  assert.equal(decode('SGVsbG8'), 'Hello');
  assert.equal(decode('8J-Riw'), '👋');
  assert.equal(decode('5LiW\n55WM\n'), '世界');
  assert.equal(decode(''), '');
});

test('round-trips large Unicode text', () => {
  const s = 'Grüße, 世界! 👋🏽 '.repeat(20000);
  assert.equal(decode(encode(s)), s);
});

test('rejects invalid input with a clear error', () => {
  assert.throws(() => decode('abc$'), /Invalid character '\$'.*position 4/);
  assert.throws(() => decode('abcde'), /Invalid length/);
  assert.throws(() => decode('ab=c'), /Padding/);
  assert.throws(() => decode('a+b_'), /mixes/);
  assert.throws(() => decode('/w=='), /not valid UTF-8/); // 0xFF
  assert.throws(() => decode('abc$'), (e) => e instanceof Base64Error && e.pos === 3);
});

test('decodeToBytes returns raw bytes', () => {
  assert.deepEqual([...decodeToBytes('/w==')], [0xff]);
});
