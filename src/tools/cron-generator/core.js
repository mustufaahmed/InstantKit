// @ts-nocheck -- ESM port of the original, tested cron-generator core (js/core); logic unchanged.
/*
 * Cron expression parser, validator and next-run calculator. No DOM; also loadable in Node, workers and the browser.
 *
 * Syntax (Vixie cron / cronie):
 *   minute hour day-of-month month day-of-week          (5 fields)
 *   second minute hour day-of-month month day-of-week   (6 fields: auto-detected, seconds first)
 *   Each field: * | n | a-b | star/n | a-b/n | a/n | comma lists of these. '?' is accepted as '*'
 *   in the two day fields. Months JAN-DEC, days SUN-SAT (case-insensitive), 0 and 7 = Sunday.
 *   Macros: @yearly @annually @monthly @weekly @daily @midnight @hourly.
 *   Day rule (Vixie): if day-of-month and day-of-week are BOTH restricted (neither starts with
 *   '*'), a day matches when EITHER matches; otherwise both must match.
 *
 * Time zones: runs are computed on the wall clock of an IANA zone. Daylight-saving behaviour
 * follows cronie: a fixed-time job (minute and hour both restricted) whose time falls in a
 * skipped hour runs once, at the instant the clock jumps; during a repeated hour it runs once
 * (the first occurrence). Jobs with '*' in the minute or hour field follow real elapsed time:
 * nothing runs in the skipped hour and the repeated hour runs twice.
 */

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

const SPECS = {
  second: { key: 'second', label: 'second', min: 0, max: 59 },
  minute: { key: 'minute', label: 'minute', min: 0, max: 59 },
  hour: { key: 'hour', label: 'hour', min: 0, max: 23 },
  dom: { key: 'dom', label: 'day-of-month', min: 1, max: 31, question: true },
  month: { key: 'month', label: 'month', min: 1, max: 12, names: MONTHS, nameBase: 1 },
  dow: { key: 'dow', label: 'day-of-week', min: 0, max: 7, names: DAYS, nameBase: 0, question: true },
};
const FIELDS5 = ['minute', 'hour', 'dom', 'month', 'dow'];
const FIELDS6 = ['second'].concat(FIELDS5);

const MACROS = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
};

const SEARCH_YEARS = 400; // the Gregorian calendar repeats every 400 years
const DAY_MS = 86400000;

function rangeText(spec) {
  let s = spec.min + '\u2013' + spec.max;
  if (spec.names === MONTHS) s += ' or JAN\u2013DEC';
  if (spec.names === DAYS) s += ' or SUN\u2013SAT';
  return s;
}

/** Parse one value (number or name). Returns a number or throws a message string. */
function parseValue(tok, spec) {
  if (/^\d+$/.test(tok)) {
    const n = parseInt(tok, 10);
    if (n < spec.min || n > spec.max) throw tok + ' is out of range ' + rangeText(spec);
    return n;
  }
  if (spec.names && /^[a-z]+$/i.test(tok)) {
    const i = spec.names.indexOf(tok.toUpperCase());
    if (i !== -1) return i + spec.nameBase;
    throw "unknown name '" + tok + "' (use " + spec.names[0] + '\u2013' + spec.names[spec.names.length - 1] + ')';
  }
  if (tok === '') throw 'missing value';
  if (/^L$|L$|W$|#/i.test(tok)) throw "'" + tok + "' is not supported in standard cron (no L, W or # modifiers)";
  throw "invalid value '" + tok + "'";
}

/**
 * Parse one field. Returns { text, values: sorted unique numbers, star, errors: [message] }.
 * For day-of-week, 7 is folded into 0 (Sunday).
 */
function parseField(text, spec) {
  const errors = [];
  const set = new Set();
  const star = text.charAt(0) === '*' || (spec.question && text.charAt(0) === '?');
  const items = text.split(',');
  for (const item of items) {
    if (item === '') { errors.push('empty item in list "' + text + '"'); continue; }
    const parts = item.split('/');
    if (parts.length > 2) { errors.push("invalid step syntax '" + item + "'"); continue; }
    const base = parts[0];
    let step = 1;
    try {
      if (parts.length === 2) {
        if (!/^\d+$/.test(parts[1]) || parseInt(parts[1], 10) === 0) throw "step must be a positive whole number (got '" + parts[1] + "')";
        step = parseInt(parts[1], 10);
      }
      let lo;
      let hi;
      if (base === '*' || (base === '?' && spec.question)) {
        if (base === '?' && (parts.length === 2 || items.length > 1)) throw "'?' must be used on its own";
        lo = spec.min;
        hi = spec.max;
      } else if (base === '?') {
        throw "'?' is only allowed in the day-of-month and day-of-week fields";
      } else if (base.indexOf('-') !== -1) {
        const ab = base.split('-');
        if (ab.length !== 2) throw "invalid range '" + base + "'";
        lo = parseValue(ab[0], spec);
        hi = parseValue(ab[1], spec);
        if (lo > hi) throw 'range ' + base + ' is reversed (start must not be greater than end)';
      } else {
        lo = parseValue(base, spec);
        hi = parts.length === 2 ? spec.max : lo;
      }
      for (let v = lo; v <= hi; v += step) set.add(spec.key === 'dow' && v === 7 ? 0 : v);
    } catch (msg) {
      if (typeof msg !== 'string') throw msg;
      errors.push(msg);
    }
  }
  return { text, values: Array.from(set).sort((a, b) => a - b), star, errors };
}

/**
 * Parse an expression.
 * Returns { valid, errors: [{field, label, message}], hasSeconds, macro, expanded, fieldTexts, fields }.
 */
function parse(expr) {
  const result = { valid: false, errors: [], hasSeconds: false, macro: null, expanded: '', fieldTexts: {}, fields: {} };
  let text = String(expr == null ? '' : expr).trim();
  if (!text) {
    result.errors.push({ field: null, label: 'expression', message: 'Expression is empty' });
    return result;
  }
  if (text.charAt(0) === '@') {
    const m = text.toLowerCase();
    if (m === '@reboot') {
      result.errors.push({ field: null, label: 'expression', message: '@reboot runs once at system start-up and has no schedule' });
      return result;
    }
    if (!MACROS[m]) {
      result.errors.push({ field: null, label: 'expression', message: "Unknown macro '" + text + "' (use @yearly, @annually, @monthly, @weekly, @daily, @midnight or @hourly)" });
      return result;
    }
    result.macro = m;
    text = MACROS[m];
  }
  const parts = text.split(/\s+/);
  if (parts.length !== 5 && parts.length !== 6) {
    result.errors.push({
      field: null,
      label: 'expression',
      message: 'Expected 5 fields (minute hour day-of-month month day-of-week), or 6 with seconds first; got ' + parts.length,
    });
    return result;
  }
  result.hasSeconds = parts.length === 6;
  const names = result.hasSeconds ? FIELDS6 : FIELDS5;
  names.forEach((name, i) => {
    const f = parseField(parts[i], SPECS[name]);
    result.fieldTexts[name] = parts[i];
    result.fields[name] = f;
    f.errors.forEach((message) => result.errors.push({ field: name, label: SPECS[name].label, message: SPECS[name].label + ': ' + message }));
  });
  if (!result.hasSeconds) {
    result.fields.second = { text: '0', values: [0], star: false, errors: [] };
  }
  result.expanded = parts.join(' ');
  result.valid = result.errors.length === 0;
  return result;
}

/* ---------------------------------------------------------------------
 * Wall-clock search (no time zone): smallest wall time >= w that matches.
 * Wall times are "UTC milliseconds" of the local date/time fields.
 * ------------------------------------------------------------------- */
function compile(p) {
  const f = p.fields;
  const table = (vals, n) => { const a = new Uint8Array(n); vals.forEach((v) => { a[v] = 1; }); return a; };
  return {
    sec: table(f.second.values, 60),
    secList: f.second.values,
    min: table(f.minute.values, 60),
    minList: f.minute.values,
    hour: table(f.hour.values, 24),
    hourList: f.hour.values,
    dom: table(f.dom.values, 32),
    mon: table(f.month.values, 13),
    monList: f.month.values,
    dow: table(f.dow.values, 7),
    domStar: f.dom.star,
    dowStar: f.dow.star,
    fixedTime: !f.minute.star && !f.hour.star,
  };
}

function nextIn(list, v) {
  for (let i = 0; i < list.length; i++) if (list[i] >= v) return list[i];
  return -1;
}

function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function dayMatches(c, y, m, d) {
  const domOk = c.dom[d] === 1;
  const dowOk = c.dow[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] === 1;
  if (c.domStar || c.dowStar) return domOk && dowOk;
  return domOk || dowOk;
}

function nextWall(c, w, limitYear) {
  const r = ((w % 1000) + 1000) % 1000;
  if (r) w += 1000 - r;
  const dt = new Date(w);
  let y = dt.getUTCFullYear();
  let mo = dt.getUTCMonth() + 1;
  let d = dt.getUTCDate();
  let h = dt.getUTCHours();
  let mi = dt.getUTCMinutes();
  let s = dt.getUTCSeconds();
  for (;;) {
    if (y > limitYear) return null;
    if (!c.mon[mo]) {
      const nm = nextIn(c.monList, mo);
      if (nm === -1) { y++; mo = c.monList[0]; } else mo = nm;
      d = 1; h = 0; mi = 0; s = 0;
      continue;
    }
    if (d > daysInMonth(y, mo)) {
      d = 1; h = 0; mi = 0; s = 0;
      if (++mo > 12) { mo = 1; y++; }
      continue;
    }
    if (!dayMatches(c, y, mo, d)) {
      d++; h = 0; mi = 0; s = 0;
      continue;
    }
    if (!c.hour[h]) {
      const nh = nextIn(c.hourList, h);
      if (nh === -1) { d++; h = 0; } else h = nh;
      mi = 0; s = 0;
      continue;
    }
    if (!c.min[mi]) {
      const nmi = nextIn(c.minList, mi);
      if (nmi === -1) {
        mi = 0;
        if (++h > 23) { h = 0; d++; }
      } else mi = nmi;
      s = 0;
      continue;
    }
    if (!c.sec[s]) {
      const ns = nextIn(c.secList, s);
      if (ns === -1) {
        s = 0;
        if (++mi > 59) { mi = 0; if (++h > 23) { h = 0; d++; } }
      } else s = ns;
      continue;
    }
    return Date.UTC(y, mo - 1, d, h, mi, s);
  }
}

/* ---------------------------------------------------------------------
 * Time zones (Intl only; no tz database of our own).
 * ------------------------------------------------------------------- */
const fmtCache = new Map();
function partsFormatter(tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric', era: 'short',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

function isValidTimeZone(tz) {
  if (!tz || typeof tz !== 'string') return false;
  try {
    partsFormatter(tz);
    return true;
  } catch (e) {
    return false;
  }
}

/** Wall-clock fields of instant t in zone tz, as a "wall ms" value. */
function wallOf(t, tz) {
  if (tz === 'UTC') return t;
  const p = {};
  for (const part of partsFormatter(tz).formatToParts(new Date(t))) p[part.type] = part.value;
  let year = parseInt(p.year, 10);
  if (p.era === 'BC' || p.era === 'B') year = 1 - year;
  const hour = parseInt(p.hour, 10) % 24;
  const d = new Date(0);
  d.setUTCFullYear(year, parseInt(p.month, 10) - 1, parseInt(p.day, 10));
  d.setUTCHours(hour, parseInt(p.minute, 10), parseInt(p.second, 10), 0);
  return d.getTime() + (((t % 1000) + 1000) % 1000);
}

/** UTC offset (ms, wall minus UTC) of zone tz at instant t. */
function offsetAt(t, tz) {
  return wallOf(t, tz) - t;
}

/** First instant in (lo, hi] whose offset differs from offBefore (1 s resolution). */
function findTransition(lo, hi, offBefore, tz) {
  while (hi - lo > 1000) {
    const mid = lo + Math.floor((hi - lo) / 2000) * 1000;
    if (offsetAt(mid, tz) === offBefore) lo = mid; else hi = mid;
  }
  return hi;
}

/**
 * Map a wall time to real instants in tz.
 *   { kind: 'single', t }
 *   { kind: 'gap', t }                        (wall time skipped; t = instant the clock jumps)
 *   { kind: 'overlap', early, late, offEarly, offLate, transition }
 */
function resolveWall(w, tz) {
  if (tz === 'UTC') return { kind: 'single', t: w };
  const o1 = offsetAt(w - DAY_MS, tz);
  const o2 = offsetAt(w + DAY_MS, tz);
  const cands = [];
  for (const o of o1 === o2 ? [o1] : [o1, o2]) {
    const t = w - o;
    if (offsetAt(t, tz) === o) cands.push({ t, o });
  }
  if (o1 === o2 && cands.length === 0) {
    // Rare: two transitions within two days. Retry with the offset found at the first guess.
    const o = offsetAt(w - o1, tz);
    if (offsetAt(w - o, tz) === o) cands.push({ t: w - o, o });
    else return { kind: 'gap', t: w - o1 };
  }
  cands.sort((a, b) => a.t - b.t);
  if (cands.length === 1) return { kind: 'single', t: cands[0].t };
  if (cands.length === 2) {
    const early = cands[0];
    const late = cands[1];
    return {
      kind: 'overlap', early: early.t, late: late.t, offEarly: early.o, offLate: late.o,
      transition: findTransition(early.t, late.t, early.o, tz),
    };
  }
  // Gap: o1 < o2 (clocks spring forward). Instants in [w - o2, w - o1] straddle the jump.
  const lo = w - Math.max(o1, o2);
  const hi = w - Math.min(o1, o2);
  return { kind: 'gap', t: findTransition(lo, hi, offsetAt(lo, tz), tz) };
}

/** Instant for a wall-clock date/time in tz (gap -> the jump instant, overlap -> first occurrence). */
function zonedToInstant(y, mo, d, h, mi, s, tz) {
  const dt = new Date(0);
  dt.setUTCFullYear(y, mo - 1, d);
  dt.setUTCHours(h, mi, s || 0, 0);
  const r = resolveWall(dt.getTime(), tz);
  return r.kind === 'overlap' ? r.early : r.t;
}

/**
 * Next `count` run instants (UTC ms) strictly after `after`.
 * opts: { after: ms, count: 10, timeZone: 'UTC' }
 * Returns { runs: [ms], complete: bool } (complete=false: fewer runs exist within 400 years).
 */
function nextRuns(parsed, opts) {
  opts = opts || {};
  if (!parsed || !parsed.valid) throw new Error('Cannot compute runs for an invalid expression');
  const tz = opts.timeZone || 'UTC';
  if (!isValidTimeZone(tz)) throw new Error('Unknown time zone: ' + tz);
  const count = Math.max(1, Math.min(1000, opts.count || 10));
  const after = Math.floor(opts.after === undefined ? Date.now() : opts.after);
  const c = compile(parsed);
  const runs = [];
  const push = (t) => {
    if (t > after && (runs.length === 0 || t > runs[runs.length - 1])) runs.push(t);
  };

  const offNow = offsetAt(after, tz);
  let startWall = after + offNow;
  // If a repeated hour starts soon, wall times just before "now" still occur again later.
  const offLater = offsetAt(after + 6 * 3600000, tz);
  if (offLater < offNow) startWall -= offNow - offLater;
  const limitYear = new Date(startWall).getUTCFullYear() + SEARCH_YEARS;

  let w = nextWall(c, Math.floor(startWall / 1000) * 1000, limitYear);
  while (w !== null && runs.length < count) {
    const r = resolveWall(w, tz);
    if (r.kind === 'single') {
      push(r.t);
      w = nextWall(c, w + 1000, limitYear);
    } else if (r.kind === 'gap') {
      if (c.fixedTime) push(r.t);
      w = nextWall(c, w + 1000, limitYear);
    } else {
      // Repeated hour: wall window [F0, F1). First occurrences, then (for '*' jobs) repeats.
      const f1 = r.transition + r.offEarly;
      const walls = [];
      let x = w;
      let useful = 0;
      while (x !== null && x < f1) {
        if (useful >= count) { x = nextWall(c, f1, limitYear); break; }
        walls.push(x);
        if (x - r.offEarly > after) useful++; // all first occurrences precede all repeats
        x = nextWall(c, x + 1000, limitYear);
      }
      walls.forEach((v) => push(v - r.offEarly));
      if (!c.fixedTime) walls.forEach((v) => push(v - r.offLate));
      w = x;
    }
  }
  return { runs: runs.slice(0, count), complete: runs.length >= count };
}

/** Display parts of instant t in tz. */
const displayCache = new Map();
function formatInZone(t, tz) {
  let f = displayCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', timeZoneName: 'short' });
    displayCache.set(tz, f);
  }
  const wall = new Date(wallOf(t, tz));
  const pad = (n, l) => String(n).padStart(l || 2, '0');
  let weekday = '';
  let zone = '';
  for (const p of f.formatToParts(new Date(t))) {
    if (p.type === 'weekday') weekday = p.value;
    if (p.type === 'timeZoneName') zone = p.value;
  }
  const off = Math.round((wall.getTime() - t) / 60000);
  const sign = off < 0 ? '-' : '+';
  const abs = Math.abs(off);
  return {
    date: pad(wall.getUTCFullYear(), 4) + '-' + pad(wall.getUTCMonth() + 1) + '-' + pad(wall.getUTCDate()),
    time: pad(wall.getUTCHours()) + ':' + pad(wall.getUTCMinutes()) + ':' + pad(wall.getUTCSeconds()),
    weekday,
    zone,
    offset: sign + pad(Math.floor(abs / 60)) + ':' + pad(abs % 60),
  };
}

/* ---------------------------------------------------------------------
 * Generator helpers: field text <-> simple UI model.
 *   { mode: 'every' } | { mode: 'specific', values } | { mode: 'range', from, to }
 *   | { mode: 'step', step, start } | { mode: 'custom', text }
 * ------------------------------------------------------------------- */
function analyzeField(text) {
  text = String(text).trim();
  let m;
  if (text === '*' || text === '?') return { mode: 'every' };
  if ((m = /^\*\/(\d+)$/.exec(text))) return { mode: 'step', step: m[1], start: '' };
  if ((m = /^(\w+)\/(\d+)$/.exec(text))) return { mode: 'step', step: m[2], start: m[1] };
  if ((m = /^(\w+)-(\w+)$/.exec(text))) return { mode: 'range', from: m[1], to: m[2] };
  if (/^\w+(,\w+)*$/.test(text)) return { mode: 'specific', values: text };
  return { mode: 'custom', text };
}

function buildField(model) {
  const t = (v) => String(v == null ? '' : v).trim().replace(/\s+/g, '');
  switch (model.mode) {
    case 'every': return '*';
    case 'specific': return t(model.values);
    case 'range': return t(model.from) + '-' + t(model.to);
    case 'step': return (t(model.start) || '*') + '/' + t(model.step);
    default: return t(model.text);
  }
}

export {
  SPECS, FIELDS5, FIELDS6, MACROS, MONTHS, DAYS, SEARCH_YEARS,
  parse, parseField, nextRuns, nextWall, compile, resolveWall, zonedToInstant, offsetAt, wallOf,
  isValidTimeZone, formatInZone, analyzeField, buildField,
};
