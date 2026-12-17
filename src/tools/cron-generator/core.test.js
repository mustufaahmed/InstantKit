import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from './core.js';
import cronstrue from '../../../vendor/cronstrue.js';

const iso = (t) => new Date(t).toISOString();
function runs(expr, from, count, tz) {
  const p = C.parse(expr);
  assert.ok(p.valid, expr + ': ' + p.errors.map((e) => e.message).join('; '));
  return C.nextRuns(p, { after: Date.parse(from), count: count || 5, timeZone: tz || 'UTC' }).runs.map(iso);
}

test('parses lists, ranges and steps', () => {
  const p = C.parse('*/15 9-17/2 1,15 * *');
  assert.ok(p.valid);
  assert.deepEqual(p.fields.minute.values, [0, 15, 30, 45]);
  assert.deepEqual(p.fields.hour.values, [9, 11, 13, 15, 17]);
  assert.deepEqual(p.fields.dom.values, [1, 15]);
  assert.deepEqual(C.parse('5/20 * * * *').fields.minute.values, [5, 25, 45]); // a/n = a to max step n
  assert.deepEqual(C.parse('1-3,10,20-22 * * * *').fields.minute.values, [1, 2, 3, 10, 20, 21, 22]);
  assert.deepEqual(C.parse('0 0 * * */2').fields.dow.values, [0, 2, 4, 6]);
  assert.deepEqual(C.parse('0 0 */10 * *').fields.dom.values, [1, 11, 21, 31]);
  assert.equal(C.parse('0 0 * * *').hasSeconds, false);
});

test('month and day names, 7 = Sunday', () => {
  const p = C.parse('0 9 * jan,MAR-May Mon-FRI');
  assert.ok(p.valid);
  assert.deepEqual(p.fields.month.values, [1, 3, 4, 5]);
  assert.deepEqual(p.fields.dow.values, [1, 2, 3, 4, 5]);
  assert.deepEqual(C.parse('0 0 * * 7').fields.dow.values, [0]);
  assert.deepEqual(C.parse('0 0 * * 5-7').fields.dow.values, [0, 5, 6]);
  assert.deepEqual(C.parse('0 0 * * SAT,SUN').fields.dow.values, [0, 6]);
  // 2026-01-04 is a Sunday
  assert.deepEqual(runs('0 0 * * 7', '2026-01-01T00:00:00Z', 2), ['2026-01-04T00:00:00.000Z', '2026-01-11T00:00:00.000Z']);
});

test('macros expand to 5-field expressions', () => {
  assert.equal(C.parse('@daily').expanded, '0 0 * * *');
  assert.equal(C.parse('@midnight').expanded, '0 0 * * *');
  assert.equal(C.parse('@hourly').expanded, '0 * * * *');
  assert.equal(C.parse('@weekly').expanded, '0 0 * * 0');
  assert.equal(C.parse('@monthly').expanded, '0 0 1 * *');
  assert.equal(C.parse('@yearly').expanded, '0 0 1 1 *');
  assert.equal(C.parse('@ANNUALLY').expanded, '0 0 1 1 *');
  assert.match(C.parse('@reboot').errors[0].message, /no schedule/);
  assert.match(C.parse('@often').errors[0].message, /Unknown macro/);
});

test('validation errors name the field and the problem', () => {
  const msgs = (e) => C.parse(e).errors.map((x) => x.message);
  assert.deepEqual(msgs('75 * * * *'), ['minute: 75 is out of range 0\u201359']);
  assert.deepEqual(msgs('0 24 * * *'), ['hour: 24 is out of range 0\u201323']);
  assert.deepEqual(msgs('0 0 0 * *'), ['day-of-month: 0 is out of range 1\u201331']);
  assert.deepEqual(msgs('0 0 * 13 *'), ['month: 13 is out of range 1\u201312 or JAN\u2013DEC']);
  assert.deepEqual(msgs('0 0 * * 8'), ['day-of-week: 8 is out of range 0\u20137 or SUN\u2013SAT']);
  assert.deepEqual(msgs('*/0 * * * *'), ["minute: step must be a positive whole number (got '0')"]);
  assert.deepEqual(msgs('0 0 * FOO *'), ["month: unknown name 'FOO' (use JAN\u2013DEC)"]);
  assert.deepEqual(msgs('30-10 * * * *'), ['minute: range 30-10 is reversed (start must not be greater than end)']);
  assert.deepEqual(msgs('0 0 L * *'), ["day-of-month: 'L' is not supported in standard cron (no L, W or # modifiers)"]);
  assert.deepEqual(msgs('1,,2 * * * *'), ['minute: empty item in list "1,,2"']);
  assert.deepEqual(msgs('? * * * *'), ["minute: '?' is only allowed in the day-of-month and day-of-week fields"]);
  assert.deepEqual(msgs('abc 99 * * *'), ["minute: invalid value 'abc'", 'hour: 99 is out of range 0\u201323']);
  assert.match(msgs('* * *')[0], /Expected 5 fields .* got 3/);
  assert.match(msgs('* * * * * * *')[0], /got 7/);
  assert.deepEqual(msgs('   '), ['Expression is empty']);
  assert.equal(C.parse('0 0 ? * MON').valid, true);
});

test('6-field expressions have seconds first', () => {
  const p = C.parse('*/20 0 9 * * 1-5');
  assert.ok(p.valid);
  assert.equal(p.hasSeconds, true);
  assert.deepEqual(p.fields.second.values, [0, 20, 40]);
  assert.deepEqual(runs('*/20 * * * * *', '2026-01-01T00:00:05Z', 3), ['2026-01-01T00:00:20.000Z', '2026-01-01T00:00:40.000Z', '2026-01-01T00:01:00.000Z']);
  assert.deepEqual(C.parse('60 * * * * *').errors.map((e) => e.message), ['second: 60 is out of range 0\u201359']);
});

test('basic next runs are strictly after the start', () => {
  assert.deepEqual(runs('*/15 * * * *', '2026-03-10T10:07:00Z', 3), ['2026-03-10T10:15:00.000Z', '2026-03-10T10:30:00.000Z', '2026-03-10T10:45:00.000Z']);
  assert.deepEqual(runs('*/15 * * * *', '2026-03-10T10:15:00Z', 1), ['2026-03-10T10:30:00.000Z']);
  assert.deepEqual(runs('0 9 * * 1-5', '2026-12-18T10:00:00Z', 2), ['2026-12-21T09:00:00.000Z', '2026-12-22T09:00:00.000Z']); // Fri -> Mon
  assert.deepEqual(runs('0 0 1 1 *', '2026-06-01T00:00:00Z', 2), ['2027-01-01T00:00:00.000Z', '2028-01-01T00:00:00.000Z']);
  assert.deepEqual(runs('59 23 31 12 *', '2026-12-31T23:59:00Z', 1), ['2027-12-31T23:59:00.000Z']);
});

test('Vixie rule: both day fields restricted -> either may match', () => {
  // 13th of the month OR Friday. Jan 2026: Fridays 2, 9, 16, 23, 30.
  assert.deepEqual(runs('0 0 13 * 5', '2026-01-01T00:00:00Z', 4), [
    '2026-01-02T00:00:00.000Z', '2026-01-09T00:00:00.000Z', '2026-01-13T00:00:00.000Z', '2026-01-16T00:00:00.000Z',
  ]);
  // Only day-of-week restricted -> only Fridays.
  assert.deepEqual(runs('0 0 * * 5', '2026-01-01T00:00:00Z', 2), ['2026-01-02T00:00:00.000Z', '2026-01-09T00:00:00.000Z']);
  // Only day-of-month restricted -> only the 13th.
  assert.deepEqual(runs('0 0 13 * *', '2026-01-01T00:00:00Z', 2), ['2026-01-13T00:00:00.000Z', '2026-02-13T00:00:00.000Z']);
  // A field starting with '*' (e.g. */2) counts as unrestricted (Vixie DOM_STAR), so both must match:
  // odd days that are Fridays -> Jan 9 and Jan 23.
  assert.deepEqual(runs('0 0 */2 * 5', '2026-01-01T00:00:00Z', 2), ['2026-01-09T00:00:00.000Z', '2026-01-23T00:00:00.000Z']);
});

test('Feb 29 and ends of months', () => {
  assert.deepEqual(runs('0 0 29 2 *', '2026-01-01T00:00:00Z', 3), ['2028-02-29T00:00:00.000Z', '2032-02-29T00:00:00.000Z', '2036-02-29T00:00:00.000Z']);
  // 2100 is not a leap year: the run after 2096-02-29 is 2104-02-29.
  assert.deepEqual(runs('0 0 29 2 *', '2096-03-01T00:00:00Z', 1), ['2104-02-29T00:00:00.000Z']);
  assert.deepEqual(runs('0 0 31 * *', '2026-01-01T00:00:00Z', 7), [
    '2026-01-31T00:00:00.000Z', '2026-03-31T00:00:00.000Z', '2026-05-31T00:00:00.000Z', '2026-07-31T00:00:00.000Z',
    '2026-08-31T00:00:00.000Z', '2026-10-31T00:00:00.000Z', '2026-12-31T00:00:00.000Z',
  ]);
  assert.deepEqual(runs('0 12 30 * *', '2026-02-01T00:00:00Z', 2), ['2026-03-30T12:00:00.000Z', '2026-04-30T12:00:00.000Z']);
});

test('impossible expressions terminate quickly and report no runs', () => {
  for (const e of ['0 0 30 2 *', '0 0 31 4,6,9,11 *', '0 0 31 2 *']) {
    const t0 = Date.now();
    const r = C.nextRuns(C.parse(e), { after: Date.parse('2026-01-01T00:00:00Z'), count: 10, timeZone: 'America/New_York' });
    assert.deepEqual(r.runs, []);
    assert.equal(r.complete, false);
    assert.ok(Date.now() - t0 < 2000, e + ' took ' + (Date.now() - t0) + ' ms');
  }
  // Feb 29 that is also... a Sunday-only (*/7 -> starred, AND rule) exists but is rare.
  const r = C.nextRuns(C.parse('0 0 29 2 */7'), { after: Date.parse('2026-01-01T00:00:00Z'), count: 2, timeZone: 'UTC' });
  assert.deepEqual(r.runs.map(iso), ['2032-02-29T00:00:00.000Z', '2060-02-29T00:00:00.000Z']);
});

test('large counts and every-second schedules are fast', () => {
  const t0 = Date.now();
  const r = C.nextRuns(C.parse('* * * * * *'), { after: Date.parse('2026-11-01T05:00:00Z'), count: 1000, timeZone: 'America/New_York' });
  assert.equal(r.runs.length, 1000);
  for (let i = 1; i < r.runs.length; i++) assert.equal(r.runs[i] - r.runs[i - 1], 1000);
  assert.ok(Date.now() - t0 < 3000);
});

test('time zones: wall-clock schedule in a fixed-offset and a DST zone', () => {
  assert.deepEqual(runs('0 9 * * *', '2026-06-01T00:00:00Z', 1, 'Asia/Kolkata'), ['2026-06-01T03:30:00.000Z']); // UTC+5:30
  assert.deepEqual(runs('0 9 * * *', '2026-06-01T00:00:00Z', 1, 'America/New_York'), ['2026-06-01T13:00:00.000Z']); // EDT
  assert.deepEqual(runs('0 9 * * *', '2026-12-01T00:00:00Z', 1, 'America/New_York'), ['2026-12-01T14:00:00.000Z']); // EST
  assert.deepEqual(runs('0 0 * * *', '2026-06-01T00:00:00Z', 1, 'Pacific/Kiritimati'), ['2026-06-01T10:00:00.000Z']); // UTC+14
});

test('DST spring forward in America/New_York (2026-03-08, 02:00 -> 03:00)', () => {
  const NY = 'America/New_York';
  // Fixed-time job in the skipped hour runs once when the clock jumps (03:00 EDT = 07:00Z).
  assert.deepEqual(runs('30 2 * * *', '2026-03-07T12:00:00Z', 3, NY), ['2026-03-08T07:00:00.000Z', '2026-03-09T06:30:00.000Z', '2026-03-10T06:30:00.000Z']);
  // Two fixed times in the gap collapse to one run; 03:00 itself is the same instant.
  assert.deepEqual(runs('0,30 2,3 8 3 *', '2026-03-01T00:00:00Z', 3, NY), ['2026-03-08T07:00:00.000Z', '2026-03-08T07:30:00.000Z', '2027-03-08T07:00:00.000Z']);
  // Hourly ('*' hour) follows real time: 01:00 EST, 03:00 EDT, 04:00 EDT.
  assert.deepEqual(runs('0 * * * *', '2026-03-08T05:30:00Z', 3, NY), ['2026-03-08T06:00:00.000Z', '2026-03-08T07:00:00.000Z', '2026-03-08T08:00:00.000Z']);
  assert.deepEqual(runs('*/30 * * * *', '2026-03-08T06:10:00Z', 3, NY), ['2026-03-08T06:30:00.000Z', '2026-03-08T07:00:00.000Z', '2026-03-08T07:30:00.000Z']);
});

test('DST fall back in America/New_York (2026-11-01, 02:00 EDT -> 01:00 EST)', () => {
  const NY = 'America/New_York';
  // Fixed-time job in the repeated hour runs once (first occurrence, 01:30 EDT = 05:30Z).
  assert.deepEqual(runs('30 1 * * *', '2026-10-31T12:00:00Z', 2, NY), ['2026-11-01T05:30:00.000Z', '2026-11-02T06:30:00.000Z']);
  // '*' hour job runs in both copies of the hour (no duplicates of the same instant).
  assert.deepEqual(runs('0,30 * * * *', '2026-11-01T04:00:00Z', 6, NY), [
    '2026-11-01T04:30:00.000Z', '2026-11-01T05:00:00.000Z', '2026-11-01T05:30:00.000Z',
    '2026-11-01T06:00:00.000Z', '2026-11-01T06:30:00.000Z', '2026-11-01T07:00:00.000Z',
  ]);
  // Starting inside the first 01:xx (EDT): the repeated 01:00 EST is still ahead.
  assert.deepEqual(runs('0,30 * * * *', '2026-11-01T05:10:00Z', 3, NY), ['2026-11-01T05:30:00.000Z', '2026-11-01T06:00:00.000Z', '2026-11-01T06:30:00.000Z']);
  // Starting inside the second 01:xx (EST).
  assert.deepEqual(runs('0,30 * * * *', '2026-11-01T06:10:00Z', 2, NY), ['2026-11-01T06:30:00.000Z', '2026-11-01T07:00:00.000Z']);
  // Fixed job starting inside the repeated hour after it already ran: next day.
  assert.deepEqual(runs('45 1 * * *', '2026-11-01T06:10:00Z', 1, NY), ['2026-11-02T06:45:00.000Z']);
});

test('zonedToInstant and formatInZone', () => {
  const NY = 'America/New_York';
  assert.equal(iso(C.zonedToInstant(2026, 7, 4, 12, 0, 0, NY)), '2026-07-04T16:00:00.000Z');
  assert.equal(iso(C.zonedToInstant(2026, 3, 8, 2, 30, 0, NY)), '2026-03-08T07:00:00.000Z'); // gap -> jump instant
  assert.equal(iso(C.zonedToInstant(2026, 11, 1, 1, 30, 0, NY)), '2026-11-01T05:30:00.000Z'); // overlap -> first
  const f = C.formatInZone(Date.parse('2026-11-01T06:30:00Z'), NY);
  assert.deepEqual(f, { date: '2026-11-01', time: '01:30:00', weekday: 'Sun', zone: 'EST', offset: '-05:00' });
  assert.equal(C.formatInZone(Date.parse('2026-06-01T03:30:00Z'), 'Asia/Kolkata').offset, '+05:30');
  assert.equal(C.isValidTimeZone('Mars/Olympus'), false);
  assert.throws(() => C.nextRuns(C.parse('* * * * *'), { timeZone: 'Mars/Olympus' }), /Unknown time zone/);
});

test('generator model round-trips field text', () => {
  const cases = { '*': { mode: 'every' }, '*/5': { mode: 'step', step: '5', start: '' }, '10/5': { mode: 'step', step: '5', start: '10' },
    '1-5': { mode: 'range', from: '1', to: '5' }, 'MON-FRI': { mode: 'range', from: 'MON', to: 'FRI' },
    '0,15,30': { mode: 'specific', values: '0,15,30' }, '7': { mode: 'specific', values: '7' }, '1-5/2': { mode: 'custom', text: '1-5/2' } };
  for (const [text, model] of Object.entries(cases)) {
    assert.deepEqual(C.analyzeField(text), model, text);
    assert.equal(C.buildField(model), text);
  }
  assert.equal(C.buildField({ mode: 'specific', values: ' 1, 2 ' }), '1,2');
});

test('descriptions from cronstrue for parsed expressions', () => {
  // Reference strings from cronstrue 3.x (bundled as vendor/cronstrue.min.js).
  const d = (e) => cronstrue.toString(C.parse(e).expanded, { use24HourTimeFormat: true });
  assert.equal(d('*/15 * * * *'), 'Every 15 minutes');
  assert.equal(d('0 9 * * 1-5'), 'At 09:00, Monday through Friday');
  assert.equal(d('@daily'), 'At 00:00');
  assert.equal(d('30 0 9 * * 1-5'), 'At 09:00:30, Monday through Friday');
});
