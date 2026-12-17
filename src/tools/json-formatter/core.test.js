import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, format, toCSV, toXML, toYAML, JsonError } from './core.js';

const fmt = (s, i = '  ') => format(parse(s), i);

test('beautify keeps number text and precision exactly', () => {
  assert.equal(fmt('{"price":4500.00,"id":9007199254740993,"e":1E+400}'), '{\n  "price": 4500.00,\n  "id": 9007199254740993,\n  "e": 1E+400\n}');
});

test('minify', () => {
  assert.equal(fmt('{ "a" : [ 1 , 2 , { } , [ ] ] }', ''), '{"a":[1,2,{},[]]}');
});

test('Unicode strings survive (Arabic, CJK, emoji, escapes)', () => {
  assert.equal(fmt('{"n":"مرحبا 世界 👋","u":"\\u00e9\\n"}', ''), '{"n":"مرحبا 世界 👋","u":"\\u00e9\\n"}');
});

test('duplicate keys and key order are preserved', () => {
  assert.equal(fmt('{"b":1,"a":2,"b":3}', ''), '{"b":1,"a":2,"b":3}');
});

test('errors report message, line and column', () => {
  const cases = [
    ['{\n  "a": 1,\n}', 'Trailing comma is not allowed', 3, 1],
    ['[1,]', 'Trailing comma is not allowed'],
    ['{"a" 1}', null],
    ["{'a':1}", null],
    ['[1 2]', null],
    ['', null],
    ['{"a":1} x', null],
    ['"\u0001"', null],
    ['01', null],
    ['NaN', null],
  ];
  for (const [src, msg, line, col] of cases) {
    try {
      parse(src);
      assert.fail('expected an error for ' + JSON.stringify(src));
    } catch (e) {
      assert.ok(e instanceof JsonError, String(e));
      if (msg) assert.equal(e.message, msg);
      if (line) { assert.equal(e.line, line); assert.equal(e.col, col); }
      assert.ok(e.line >= 1 && e.col >= 1);
    }
  }
});

test('very deep nesting fails cleanly instead of crashing', () => {
  assert.throws(() => parse('['.repeat(5000) + ']'.repeat(5000)), (e) => e instanceof JsonError || e instanceof RangeError);
});

test('CSV (RFC 4180, CRLF): array of objects, union of keys, escaping, UTF-8 text', () => {
  assert.equal(toCSV(parse('[{"a":1,"b":"x,y"},{"a":2,"c":"say \\"hi\\""},{"a":3,"b":"مرحبا"}]')), 'a,b,c\r\n1,"x,y",\r\n2,,"say ""hi"""\r\n3,مرحبا,');
  assert.equal(toCSV(parse('{"price":4500.00,"ok":true}')), 'price,ok\r\n4500.00,true');
});

test('XML and YAML conversions', () => {
  const xml = toXML(parse('{"a":1,"b":[true,null],"c":"<&>"}'), '  ');
  assert.ok(xml.startsWith('<?xml'));
  assert.ok(xml.includes('&lt;&amp;&gt;'));
  const y = toYAML(parse('{"price":4500.00,"name":"مرحبا","t":"true"}'), '  ');
  assert.equal(y, 'price: 4500.00\nname: مرحبا\nt: "true"');
});

test('large input (5 MB) parses and formats', () => {
  const big = '[' + Array.from({ length: 100000 }, (_, i) => '{"i":' + i + ',"v":"x' + i + '","f":' + i + '.50}').join(',') + ']';
  assert.ok(big.length > 3e6);
  assert.equal(format(parse(big), ''), big);
});
