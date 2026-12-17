import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as U from './core.js';

const RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test('v4: canonical format, version 4 and RFC variant bits (native and getRandomValues paths)', () => {
  for (const native of [true, false]) {
    for (let i = 0; i < 2000; i++) {
      const u = U.v4({ native });
      assert.match(u, RE);
      assert.equal(u[14], '4');
      assert.ok('89ab'.includes(u[19]), u);
    }
  }
});

test('v4: 100 000 generated values are unique', () => {
  const set = new Set(U.generate(10000, { version: 4 }));
  for (let i = 0; i < 90000; i++) set.add(U.v4({ native: false }));
  assert.equal(set.size, 100000);
});

test('v4: random bits are not biased (each hex position is roughly uniform)', () => {
  const counts = new Array(16).fill(0);
  for (let i = 0; i < 16000; i++) counts[parseInt(U.v4({ native: false })[0], 16)]++;
  for (const c of counts) assert.ok(c > 800 && c < 1200, String(counts));
});

test('v7: format, version/variant bits and embedded timestamp', () => {
  const t = Date.UTC(2024, 0, 2, 3, 4, 5, 678);
  U._v7State.ms = -1;
  const u = U.v7(t);
  assert.match(u, RE);
  assert.equal(u[14], '7');
  assert.ok('89ab'.includes(u[19]));
  assert.equal(parseInt(u.replace(/-/g, '').slice(0, 12), 16), t);
  const info = U.inspect(u);
  assert.equal(info.version, 7);
  assert.equal(info.timestampMs, t);
  assert.equal(new Date(info.timestampMs).toISOString(), '2024-01-02T03:04:05.678Z');
});

test('v7: strictly increasing within the same millisecond, across counter overflow, and with a clock going back', () => {
  U._v7State.ms = -1;
  const fixed = 1700000000000;
  const list = [];
  for (let i = 0; i < 10000; i++) list.push(U.v7(fixed)); // forces counter overflow (12 bits)
  list.push(U.v7(fixed - 5000)); // clock moved backwards
  for (let i = 1; i < list.length; i++) assert.ok(list[i] > list[i - 1], 'order at ' + i);
  assert.equal(new Set(list).size, list.length);
  assert.ok(U.inspect(list[0]).timestampMs === fixed);
  // Real-time generation is sorted too.
  const live = U.generate(10000, { version: 7 });
  assert.deepEqual([...live].sort(), live);
});

test('generate: count validation and formatting options', () => {
  assert.throws(() => U.generate(0), RangeError);
  assert.throws(() => U.generate(10001), RangeError);
  assert.throws(() => U.generate(2.5), RangeError);
  assert.throws(() => U.generate('abc'), RangeError);
  assert.equal(U.generate(1).length, 1);
  assert.equal(U.generate('25').length, 25);
  const [a] = U.generate(1, { uppercase: true, hyphens: false, braces: true });
  assert.match(a, /^\{[0-9A-F]{32}\}$/);
  assert.equal(U.formatUuid('0189a2b4-0000-7000-8000-000000000000', { uppercase: true }), '0189A2B4-0000-7000-8000-000000000000');
});

test('inspect: accepted spellings, nil/max, v1 timestamp, errors', () => {
  const canon = 'f81d4fae-7dec-11d0-a765-00a0c91e6bf6'; // RFC 9562 / RFC 4122 example (v1)
  for (const s of [canon, canon.toUpperCase(), '{' + canon + '}', 'urn:uuid:' + canon, canon.replace(/-/g, '')]) {
    const r = U.inspect(s);
    assert.equal(r.valid, true, s);
    assert.equal(r.canonical, canon);
    assert.equal(r.version, 1);
    assert.equal(r.variant, 'rfc');
  }
  // 1997-02-03T17:43:12.216Z is the creation time encoded in the RFC example.
  assert.equal(new Date(U.inspect(canon).timestampMs).toISOString(), '1997-02-03T17:43:12.216Z');
  // RFC 9562 appendix A.6 v7 example: 017F22E2-79B0-7CC3-98C4-DC0C0C07398F = 2022-02-22T19:22:22Z
  assert.equal(new Date(U.inspect('017F22E2-79B0-7CC3-98C4-DC0C0C07398F').timestampMs).toISOString(), '2022-02-22T19:22:22.000Z');
  // RFC 9562 appendix A.5 v6 example (same instant as the A.1 v1 example).
  assert.equal(new Date(U.inspect('1EC9414C-232A-6B00-B3C8-9F6BDECED846').timestampMs).toISOString(), '2022-02-22T19:22:22.000Z');
  assert.equal(U.inspect('00000000-0000-0000-0000-000000000000').nil, true);
  assert.equal(U.inspect('ffffffff-ffff-ffff-ffff-ffffffffffff').max, true);
  assert.equal(U.inspect('').valid, false);
  assert.match(U.inspect('f81d4fae-7dec-11d0-a765-00a0c91e6bfz').error, /"z" is not a hexadecimal digit/);
  assert.match(U.inspect('f81d4fae-7dec').error, /got 12/);
  assert.equal(U.inspect('f81d4fae-7dec-11d0-c765-00a0c91e6bf6').variant, 'microsoft');
});
