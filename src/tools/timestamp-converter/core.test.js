import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from './core.js';

const iso = (ms) => new Date(ms).toISOString();
const wall = (s, tz) => T.zonedToUtc(T.parseLocalDateTime(s), tz);

test('known conversions (seconds)', () => {
  assert.equal(iso(T.parseTimestamp('0').ms), '1970-01-01T00:00:00.000Z');
  assert.equal(iso(T.parseTimestamp('1700000000').ms), '2023-11-14T22:13:20.000Z');
  assert.equal(iso(T.parseTimestamp('2147483647').ms), '2038-01-19T03:14:07.000Z'); // 32-bit time_t limit
  assert.equal(iso(T.parseTimestamp('-1').ms), '1969-12-31T23:59:59.000Z');
  assert.equal(iso(T.parseTimestamp('-86400').ms), '1969-12-31T00:00:00.000Z');
});

test('auto unit detection by digit count, with explicit overrides', () => {
  const s = T.parseTimestamp('1700000000');
  assert.equal(s.unit, 's');
  assert.equal(s.detected, true);
  const ms = T.parseTimestamp('1700000000123');
  assert.equal(ms.unit, 'ms');
  assert.equal(iso(ms.ms), '2023-11-14T22:13:20.123Z');
  const us = T.parseTimestamp('1700000000123456');
  assert.equal(us.unit, 'us');
  assert.equal(iso(us.ms), '2023-11-14T22:13:20.123Z');
  const ns = T.parseTimestamp('1700000000123456789');
  assert.equal(ns.unit, 'ns');
  assert.equal(ns.ns, 1700000000123456789n);
  assert.equal(iso(ns.ms), '2023-11-14T22:13:20.123Z');
  assert.equal(T.parseTimestamp('1700000000', 'ms').ms, 1700000000);
  assert.equal(T.parseTimestamp('1700000000123', 's').ms, 1700000000123000);
  assert.equal(T.parseTimestamp('-1700000000123').unit, 'ms');
});

test('decimals and negatives are exact (floored to the millisecond for the date)', () => {
  const p = T.parseTimestamp('1700000000.5');
  assert.equal(p.ms, 1700000000500);
  assert.equal(T.nsToDecimal(p.ns, 1000000n), '1700000000500');
  const n = T.parseTimestamp('-1.5');
  assert.equal(n.ms, -1500);
  assert.equal(iso(n.ms), '1969-12-31T23:59:58.500Z');
  const tiny = T.parseTimestamp('-0.0001');
  assert.equal(tiny.ms, -1); // floor, not truncation toward zero
  assert.equal(T.nsToDecimal(tiny.ns, 1000000000n), '-0.0001');
  assert.equal(T.describe(tiny.ms, 'UTC', 0, tiny.ns).milliseconds, '-0.1');
  assert.equal(T.parseTimestamp(' 1_700_000_000 ').ms, 1700000000000);
  assert.equal(T.parseTimestamp('.5').ms, 500);
});

test('validation: empty, non-numeric, out of range', () => {
  assert.throws(() => T.parseTimestamp(''), /Enter a Unix timestamp/);
  assert.throws(() => T.parseTimestamp('abc'), /Not a number: "a" is not allowed/);
  assert.throws(() => T.parseTimestamp('1.2.3'), /Not a number/);
  assert.throws(() => T.parseTimestamp('-'), /Not a number/);
  assert.throws(() => T.parseTimestamp('8640000000001', 's'), /Out of range/);
  assert.throws(() => T.parseTimestamp('8640000000000001', 'ms'), /Out of range/);
  assert.throws(() => T.parseTimestamp('9'.repeat(40)), /Out of range/);
  assert.equal(iso(T.parseTimestamp('8640000000000', 's').ms), '+275760-09-13T00:00:00.000Z');
  assert.equal(iso(T.parseTimestamp('-8640000000000000', 'ms').ms), '-271821-04-20T00:00:00.000Z');
});

test('describe: all representations for a zone with a half-hour offset (Asia/Kolkata +05:30)', () => {
  const d = T.describe(1700000000000, 'Asia/Kolkata', 1700000000000 + 3 * 86400000);
  assert.equal(d.utcIso, '2023-11-14T22:13:20.000Z');
  assert.equal(d.zoneIso, '2023-11-15T03:43:20.000+05:30');
  assert.equal(d.rfc2822, 'Wed, 15 Nov 2023 03:43:20 +0530');
  assert.equal(d.zoneLong, 'Wednesday, November 15, 2023 at 03:43:20 GMT+05:30');
  assert.equal(d.dayOfWeek, 'Wednesday');
  assert.equal(d.relative, '3 days ago');
  assert.equal(d.seconds, '1700000000');
  assert.equal(d.milliseconds, '1700000000000');
  assert.equal(T.describe(0, 'UTC', 0).rfc2822, 'Thu, 01 Jan 1970 00:00:00 +0000');
});

test('offsets: Kathmandu +05:45, Lord Howe +10:30/+11:00, New York EST/EDT, historic LMT', () => {
  assert.equal(T.isoInZone(Date.UTC(2024, 5, 1, 6, 15), 'Asia/Kathmandu'), '2024-06-01T12:00:00.000+05:45');
  assert.equal(T.formatOffset(T.offsetAt(Date.UTC(2024, 6, 1), 'Australia/Lord_Howe')), '+10:30'); // southern winter
  assert.equal(T.formatOffset(T.offsetAt(Date.UTC(2024, 0, 1), 'Australia/Lord_Howe')), '+11:00'); // half-hour DST
  assert.equal(T.formatOffset(T.offsetAt(Date.UTC(2024, 0, 1), 'America/New_York')), '-05:00');
  assert.equal(T.formatOffset(T.offsetAt(Date.UTC(2024, 6, 1), 'America/New_York')), '-04:00');
  assert.equal(T.formatOffset(T.offsetAt(Date.UTC(1900, 0, 1), 'Asia/Kathmandu')), '+05:41:16'); // Kathmandu LMT
});

test('wall time -> instant: normal times', () => {
  assert.equal(iso(wall('2023-11-15T03:43:20', 'Asia/Kolkata').ms), '2023-11-14T22:13:20.000Z');
  assert.equal(iso(wall('2024-06-01T12:00:00', 'Asia/Kathmandu').ms), '2024-06-01T06:15:00.000Z');
  assert.equal(iso(wall('1970-01-01T00:00', 'UTC').ms), '1970-01-01T00:00:00.000Z');
  assert.equal(wall('2024-07-04T12:00:00', 'America/New_York').kind, 'ok');
  assert.equal(iso(wall('2024-07-04T12:00:00', 'America/New_York').ms), '2024-07-04T16:00:00.000Z');
  assert.equal(iso(wall('0050-06-15T00:00:00', 'UTC').ms), '0050-06-15T00:00:00.000Z'); // two-digit year not mapped to 19xx
});

test('wall time -> instant: spring-forward gap (America/New_York 2024-03-10 02:30)', () => {
  const r = wall('2024-03-10T02:30:00', 'America/New_York');
  assert.equal(r.kind, 'gap');
  assert.equal(r.shiftMs, 3600000);
  assert.equal(iso(r.ms), '2024-03-10T07:30:00.000Z'); // = 03:30 EDT
  assert.equal(T.isoInZone(r.ms, 'America/New_York'), '2024-03-10T03:30:00.000-04:00');
});

test('wall time -> instant: fall-back overlap (America/New_York 2024-11-03 01:30) picks the earlier', () => {
  const r = wall('2024-11-03T01:30:00', 'America/New_York');
  assert.equal(r.kind, 'ambiguous');
  assert.equal(iso(r.ms), '2024-11-03T05:30:00.000Z'); // 01:30 EDT
  assert.equal(iso(r.later), '2024-11-03T06:30:00.000Z'); // 01:30 EST
  assert.equal(T.formatOffset(r.offset), '-04:00');
  assert.equal(T.formatOffset(r.laterOffset), '-05:00');
});

test('wall time -> instant: Lord Howe 30-minute DST gap and overlap', () => {
  const gap = wall('2024-10-06T02:15:00', 'Australia/Lord_Howe');
  assert.equal(gap.kind, 'gap');
  assert.equal(gap.shiftMs, 1800000);
  assert.equal(T.isoInZone(gap.ms, 'Australia/Lord_Howe'), '2024-10-06T02:45:00.000+11:00');
  const amb = wall('2024-04-07T01:45:00', 'Australia/Lord_Howe');
  assert.equal(amb.kind, 'ambiguous');
  assert.equal(amb.later - amb.ms, 1800000);
  assert.equal(T.isoInZone(amb.ms, 'Australia/Lord_Howe'), '2024-04-07T01:45:00.000+11:00');
});

test('round trip: every 3 hours of 2024 in several zones', () => {
  for (const tz of ['Europe/London', 'America/New_York', 'Australia/Lord_Howe', 'Asia/Kathmandu', 'Pacific/Chatham']) {
    for (let t = Date.UTC(2024, 0, 1); t < Date.UTC(2025, 0, 1); t += 3 * 3600000) {
      const f = T.zonedFields(t, tz);
      const r = T.zonedToUtc(f, tz);
      if (r.kind === 'ambiguous') assert.ok(r.ms === t || r.later === t, tz + ' ' + iso(t));
      else assert.equal(r.ms, t, tz + ' ' + iso(t));
    }
  }
});

test('parseLocalDateTime: datetime-local values with or without seconds, validation', () => {
  assert.deepEqual(T.parseLocalDateTime('2024-03-10T02:30'), { year: 2024, month: 3, day: 10, hour: 2, minute: 30, second: 0, ms: 0 });
  assert.equal(T.parseLocalDateTime('2024-03-10 02:30:15.5').ms, 500);
  assert.throws(() => T.parseLocalDateTime(''), /YYYY-MM-DD/);
  assert.throws(() => T.parseLocalDateTime('2023-02-29T00:00'), /Day must be 01-28/);
  assert.throws(() => T.parseLocalDateTime('2024-13-01T00:00'), /Month/);
  assert.throws(() => T.parseLocalDateTime('2024-01-01T24:00'), /Time must be/);
  assert.equal(T.toLocalInputValue(T.zonedFields(1700000000000, 'Asia/Kolkata')), '2023-11-15T03:43:20');
});

test('relative time and zone list', () => {
  assert.equal(T.relative(0, 0), 'now');
  assert.equal(T.relative(0, 3 * 86400000), '3 days ago');
  assert.equal(T.relative(2 * 3600000, 0), 'in 2 hours');
  assert.equal(T.relative(0, 400 * 86400000), 'last year');
  const zones = T.listZones();
  assert.equal(zones[0], 'UTC');
  assert.ok(zones.includes('Asia/Kathmandu') && zones.includes('Asia/Kolkata')); // current names present even if Intl lists old ones
  assert.equal(new Set(zones).size, zones.length);
  assert.equal(T.isValidZone('Mars/Olympus'), false);
});
