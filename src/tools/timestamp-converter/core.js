// @ts-nocheck -- ESM port of the original, tested timestamp-converter core (js/core); logic unchanged.
/*
 * Unix timestamp <-> date conversion in any IANA time zone, using only
 * Intl (the browser's own time zone database). No DOM; loadable in Node
 * (tests), workers and the browser.
 */

const MAX_MS = 8.64e15; // ECMAScript Date range: ±100 000 000 days around 1970
const UNITS = {
  s: { factor: 1000000000n, name: 'seconds' },
  ms: { factor: 1000000n, name: 'milliseconds' },
  us: { factor: 1000n, name: 'microseconds' },
  ns: { factor: 1n, name: 'nanoseconds' },
};

class TimestampError extends Error {}

/* ------------------------------------------------------------------ */
/* Exact decimal arithmetic on nanoseconds (BigInt)                     */
/* ------------------------------------------------------------------ */

function floorDiv(a, b) {
  const q = a / b;
  return (a % b !== 0n && (a < 0n) !== (b < 0n)) ? q - 1n : q;
}

/** Exact decimal string of ns / factor, trailing zeros trimmed. */
function nsToDecimal(ns, factor) {
  const neg = ns < 0n;
  const a = neg ? -ns : ns;
  const int = a / factor;
  let frac = '';
  if (factor > 1n) {
    const digits = String(factor).length - 1;
    frac = String(a % factor).padStart(digits, '0').replace(/0+$/, '');
  }
  return (neg && (int !== 0n || frac) ? '-' : '') + int + (frac ? '.' + frac : '');
}

/**
 * Parse a timestamp string. unit: 'auto' | 's' | 'ms' | 'us' | 'ns'.
 * Auto-detection by the number of integer digits: up to 11 = seconds
 * (covers ±3 170 years), 12-14 = milliseconds, 15-17 = microseconds,
 * 18+ = nanoseconds.
 * Returns { ns (BigInt), ms (Number, floored), unit, detected, digits }.
 */
function parseTimestamp(input, unit) {
  const raw = String(input === undefined || input === null ? '' : input).trim().replace(/[_\s,]/g, '');
  if (!raw) throw new TimestampError('Enter a Unix timestamp, e.g. 1700000000.');
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(raw);
  if (!m || (!m[2] && !m[3])) {
    const bad = raw.search(/[^0-9+\-.]/);
    throw new TimestampError('Not a number: ' + (bad !== -1 ? '"' + raw[bad] + '" is not allowed' : 'use digits with an optional sign and decimal point') + '.');
  }
  const neg = m[1] === '-';
  const intDigits = m[2].replace(/^0+(?=\d)/, '') || '0';
  const fracDigits = m[3] || '';
  let u = unit || 'auto';
  const digits = intDigits === '0' ? 1 : intDigits.length;
  let detected = false;
  if (u === 'auto') {
    detected = true;
    u = digits <= 11 ? 's' : digits <= 14 ? 'ms' : digits <= 17 ? 'us' : 'ns';
  }
  if (!UNITS[u]) throw new TimestampError('Unknown unit ' + u);
  const factor = UNITS[u].factor;
  const fdLen = String(factor).length - 1; // fraction digits representable in ns
  const frac = fracDigits.slice(0, fdLen).padEnd(fdLen, '0');
  if (intDigits.length > 30) throw outOfRange();
  let ns = BigInt(intDigits) * factor + (fdLen ? BigInt(frac) : 0n);
  if (neg) ns = -ns;
  const ms = floorDiv(ns, 1000000n);
  if (ms > BigInt(MAX_MS) || ms < -BigInt(MAX_MS)) throw outOfRange();
  return { ns, ms: Number(ms), unit: u, unitName: UNITS[u].name, detected, digits, truncated: fracDigits.length > fdLen };
}

function outOfRange() {
  return new TimestampError('Out of range: dates must be within ±8.64e15 ms (±100 000 000 days) of 1970-01-01, i.e. years −271821 to 275760.');
}

/* ------------------------------------------------------------------ */
/* Time zones                                                           */
/* ------------------------------------------------------------------ */

const FALLBACK_ZONES = [
  'UTC', 'Africa/Cairo', 'Africa/Johannesburg', 'Africa/Lagos', 'Africa/Nairobi', 'America/Anchorage',
  'America/Argentina/Buenos_Aires', 'America/Bogota', 'America/Chicago', 'America/Denver', 'America/Halifax',
  'America/Los_Angeles', 'America/Mexico_City', 'America/New_York', 'America/Phoenix', 'America/Sao_Paulo',
  'America/St_Johns', 'America/Toronto', 'Asia/Bangkok', 'Asia/Dhaka', 'Asia/Dubai', 'Asia/Hong_Kong',
  'Asia/Jakarta', 'Asia/Jerusalem', 'Asia/Karachi', 'Asia/Kathmandu', 'Asia/Kolkata', 'Asia/Manila',
  'Asia/Riyadh', 'Asia/Seoul', 'Asia/Shanghai', 'Asia/Singapore', 'Asia/Tehran', 'Asia/Tokyo',
  'Atlantic/Azores', 'Atlantic/Reykjavik', 'Australia/Adelaide', 'Australia/Brisbane', 'Australia/Lord_Howe',
  'Australia/Perth', 'Australia/Sydney', 'Europe/Amsterdam', 'Europe/Athens', 'Europe/Berlin', 'Europe/Dublin',
  'Europe/Istanbul', 'Europe/Lisbon', 'Europe/London', 'Europe/Madrid', 'Europe/Moscow', 'Europe/Paris',
  'Europe/Rome', 'Europe/Stockholm', 'Pacific/Auckland', 'Pacific/Chatham', 'Pacific/Honolulu', 'Pacific/Kiritimati',
];

const MODERN_NAMES = ['Asia/Ho_Chi_Minh', 'Asia/Yangon', 'Europe/Kyiv', 'America/Nuuk', 'Pacific/Kanton', 'Atlantic/Faroe', 'America/Indiana/Indianapolis', 'America/Kentucky/Louisville'];

function localZone() {
  try { return new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; }
}

function isValidZone(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch (e) { return false; }
}

/** All zones: UTC and the browser's zone first, then the rest alphabetically. */
function listZones() {
  let all;
  try { all = Intl.supportedValuesOf('timeZone'); } catch (e) { all = FALLBACK_ZONES.filter(isValidZone); }
  // Browsers list some zones under their old CLDR names (Asia/Calcutta); add the current IANA names too.
  const modern = FALLBACK_ZONES.concat(MODERN_NAMES).filter((z) => !all.includes(z) && isValidZone(z));
  const local = localZone();
  const rest = Array.from(new Set(all.concat(modern))).filter((z) => z !== 'UTC' && z !== local).sort();
  return local === 'UTC' ? ['UTC'].concat(rest) : ['UTC', local].concat(rest);
}

const dtfCache = new Map();
function partsFormatter(tz) {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', era: 'short',
      year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short',
    });
    dtfCache.set(tz, f);
  }
  return f;
}

const WEEKDAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Wall-clock fields of an instant in a zone: { year (ISO, astronomical), month, day, hour, minute, second, ms, weekday }. */
function zonedFields(ms, tz) {
  const p = {};
  for (const part of partsFormatter(tz).formatToParts(new Date(ms))) p[part.type] = part.value;
  let year = Number(p.year);
  if (/^B/i.test(p.era)) year = 1 - year; // 1 BC = year 0
  return {
    year,
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour) % 24,
    minute: Number(p.minute),
    second: Number(p.second),
    ms: ((ms % 1000) + 1000) % 1000,
    weekday: WEEKDAYS[p.weekday],
  };
}

/** Wall-clock fields interpreted as if they were UTC, in ms (works for years 0-99 and negative years). */
function fieldsAsUtc(f) {
  // Days from civil (proleptic Gregorian), pure arithmetic so it also works just past the Date range.
  const y = f.month <= 2 ? f.year - 1 : f.year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = (f.month + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + f.day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  const days = era * 146097 + doe - 719468;
  return days * 86400000 + f.hour * 3600000 + f.minute * 60000 + (f.second || 0) * 1000 + (f.ms || 0);
}

/** UTC offset of a zone at an instant, in ms (east positive). */
function offsetAt(ms, tz) {
  const whole = ms - (((ms % 1000) + 1000) % 1000);
  const f = zonedFields(whole, tz);
  f.ms = 0;
  return fieldsAsUtc(f) - whole;
}

function pad(n, w) {
  const s = String(Math.abs(n)).padStart(w || 2, '0');
  return n < 0 ? '-' + s : s;
}

/** "+05:30", "-04:00", "+00:00"; seconds are added for historic LMT offsets ("+00:53:28"). */
function formatOffset(offMs) {
  const sign = offMs < 0 ? '-' : '+';
  const total = Math.round(Math.abs(offMs) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor(total / 60) % 60;
  const s = total % 60;
  return sign + pad(h) + ':' + pad(m) + (s ? ':' + pad(s) : '');
}

function isoYear(y) {
  if (y >= 0 && y <= 9999) return pad(y, 4);
  return (y < 0 ? '-' : '+') + String(Math.abs(y)).padStart(6, '0');
}

/** ISO 8601 with offset in a zone, e.g. 2023-11-15T03:43:20.000+05:30. */
function isoInZone(ms, tz) {
  const f = zonedFields(ms, tz);
  const off = offsetAt(ms, tz);
  return isoYear(f.year) + '-' + pad(f.month) + '-' + pad(f.day) + 'T' + pad(f.hour) + ':' + pad(f.minute) + ':' + pad(f.second) +
    '.' + pad(f.ms, 3) + formatOffset(off);
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** RFC 2822 date in a zone, e.g. "Tue, 14 Nov 2023 22:13:20 +0000" (offset rounded to minutes). */
function rfc2822(ms, tz) {
  const f = zonedFields(ms, tz);
  const off = Math.round(offsetAt(ms, tz) / 60000);
  const sign = off < 0 ? '-' : '+';
  const a = Math.abs(off);
  return DAY_NAMES[f.weekday].slice(0, 3) + ', ' + pad(f.day) + ' ' + MONTHS[f.month - 1] + ' ' + (f.year < 0 ? f.year : pad(f.year, 4)) + ' ' +
    pad(f.hour) + ':' + pad(f.minute) + ':' + pad(f.second) + ' ' + sign + pad(Math.floor(a / 60)) + pad(a % 60);
}

/** Human-readable date/time in a zone with its offset, e.g. "Wednesday, November 15, 2023 at 03:43:20 GMT+05:30". */
function longInZone(ms, tz, locale) {
  const base = { timeZone: tz, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' };
  if (Math.abs(ms) > MAX_MS) return '';
  if (zonedFields(ms, tz).year < 1) base.era = 'short';
  try {
    return new Intl.DateTimeFormat(locale || 'en-US', Object.assign({ timeZoneName: 'longOffset' }, base)).format(new Date(ms));
  } catch (e) {
    return new Intl.DateTimeFormat(locale || 'en-US', Object.assign({ timeZoneName: 'short' }, base)).format(new Date(ms));
  }
}

/** Abbreviation or name of the zone at an instant ("EST", "GMT+5:30"). */
function zoneAbbr(ms, tz) {
  try {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(new Date(ms));
    const n = p.find((x) => x.type === 'timeZoneName');
    return n ? n.value : '';
  } catch (e) { return ''; }
}

/** "3 days ago" / "in 2 hours" / "now". */
function relative(ms, nowMs) {
  const diff = ms - nowMs;
  const a = Math.abs(diff);
  const steps = [
    [60000, 1000, 'second'],
    [3600000, 60000, 'minute'],
    [86400000, 3600000, 'hour'],
    [86400000 * 30, 86400000, 'day'],
    [86400000 * 365, 86400000 * 30.436875, 'month'],
    [Infinity, 86400000 * 365.2425, 'year'],
  ];
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (a < 1000) return rtf.format(0, 'second');
  for (const [limit, size, unit] of steps) {
    if (a < limit) return rtf.format(Math.trunc(diff / size), unit);
  }
  return '';
}

/**
 * All the representations shown for one instant.
 * Returns { utcIso, zoneLong, zoneIso, local, localIso, rfc2822, relative, dayOfWeek, seconds, milliseconds, offset, abbr }.
 */
function describe(ms, tz, nowMs, ns) {
  if (!Number.isFinite(ms) || Math.abs(ms) > MAX_MS) throw outOfRange();
  const exact = ns === undefined ? BigInt(ms) * 1000000n : ns;
  const f = zonedFields(ms, tz);
  const local = localZone();
  return {
    utcIso: new Date(ms).toISOString(),
    zoneLong: longInZone(ms, tz),
    zoneIso: isoInZone(ms, tz),
    local: longInZone(ms, local),
    localZone: local,
    rfc2822: rfc2822(ms, tz),
    relative: relative(ms, nowMs === undefined ? Date.now() : nowMs),
    dayOfWeek: DAY_NAMES[f.weekday],
    seconds: nsToDecimal(exact, 1000000000n),
    milliseconds: nsToDecimal(exact, 1000000n),
    offset: formatOffset(offsetAt(ms, tz)),
    abbr: zoneAbbr(ms, tz),
  };
}

/* ------------------------------------------------------------------ */
/* Wall-clock time in a zone -> instant                                */
/* ------------------------------------------------------------------ */

/** Parse "YYYY-MM-DDTHH:mm[:ss[.sss]]" (the datetime-local format; a space also works). */
function parseLocalDateTime(s) {
  const m = /^\s*(-?\d{4,6})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?)?\s*$/.exec(String(s || ''));
  if (!m) throw new TimestampError('Enter a date and time as YYYY-MM-DD HH:mm:ss.');
  const f = {
    year: Number(m[1]), month: Number(m[2]), day: Number(m[3]),
    hour: Number(m[4] || 0), minute: Number(m[5] || 0), second: Number(m[6] || 0),
    ms: m[7] ? Number(m[7].padEnd(3, '0')) : 0,
  };
  if (f.month < 1 || f.month > 12) throw new TimestampError('Month must be 01-12.');
  const leap = (f.year % 4 === 0 && f.year % 100 !== 0) || f.year % 400 === 0;
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][f.month - 1];
  if (f.day < 1 || f.day > dim) throw new TimestampError('Day must be 01-' + dim + ' for that month.');
  if (f.hour > 23 || f.minute > 59 || f.second > 59) throw new TimestampError('Time must be within 00:00:00-23:59:59.');
  return f;
}

/**
 * Convert wall-clock fields in an IANA zone to an instant.
 * The offset is resolved by testing the candidate offsets in effect around
 * that wall time (a transition changes it at most once a day):
 *  - one match: normal time;
 *  - two matches: ambiguous (clocks went back) - the earlier instant is used;
 *  - no match: the time falls in a gap (clocks went forward) - it is shifted
 *    forward by the gap length, like Temporal's "compatible" disambiguation.
 * Returns { ms, kind: 'ok'|'ambiguous'|'gap', offset, later?, shiftMs?, wall? }.
 */
function zonedToUtc(fields, tz) {
  const W = fieldsAsUtc(fields);
  if (!Number.isFinite(W)) throw outOfRange();
  const offsets = new Set();
  for (const probe of [W - 86400000, W, W + 86400000]) {
    if (Math.abs(probe) <= MAX_MS) {
      const o = offsetAt(probe, tz);
      offsets.add(o);
      if (Math.abs(probe - o) <= MAX_MS) offsets.add(offsetAt(probe - o, tz));
    }
  }
  const valid = [];
  for (const o of offsets) {
    const t = W - o;
    if (Math.abs(t) <= MAX_MS && offsetAt(t, tz) === o && !valid.includes(t)) valid.push(t);
  }
  valid.sort((a, b) => a - b);
  if (valid.length === 1) return { ms: valid[0], kind: 'ok', offset: W - valid[0] };
  if (valid.length > 1) {
    return { ms: valid[0], kind: 'ambiguous', offset: W - valid[0], later: valid[valid.length - 1], laterOffset: W - valid[valid.length - 1] };
  }
  // Gap: offsets before (o1) and after (o2) the transition; W - o1 lands after the gap.
  const before = offsetAt(W - 86400000, tz);
  const after = offsetAt(W + 86400000, tz);
  const t = W - before;
  if (Math.abs(t) > MAX_MS) throw outOfRange();
  const shift = after - before;
  return { ms: t, kind: 'gap', offset: offsetAt(t, tz), shiftMs: shift, wall: zonedFields(t, tz) };
}

/** Wall-clock fields formatted as the value of an <input type=datetime-local step=1>. */
function toLocalInputValue(f) {
  return isoYear(f.year) + '-' + pad(f.month) + '-' + pad(f.day) + 'T' + pad(f.hour) + ':' + pad(f.minute) + ':' + pad(f.second);
}

function durationLabel(msAbs) {
  const min = Math.round(msAbs / 60000);
  const h = Math.floor(min / 60);
  const m = min % 60;
  return (h ? h + (h === 1 ? ' hour' : ' hours') : '') + (h && m ? ' ' : '') + (m ? m + (m === 1 ? ' minute' : ' minutes') : '') || '0 minutes';
}

export {
  MAX_MS, UNITS, TimestampError, parseTimestamp, nsToDecimal, listZones, localZone, isValidZone, FALLBACK_ZONES,
  zonedFields, fieldsAsUtc, offsetAt, formatOffset, isoInZone, rfc2822, longInZone, zoneAbbr, relative, describe,
  parseLocalDateTime, zonedToUtc, toLocalInputValue, durationLabel,
};
