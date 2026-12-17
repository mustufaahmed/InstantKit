// @ts-nocheck -- ESM port of the original, tested uuid-generator core (js/core); logic unchanged.
/*
 * RFC 9562 UUIDs: random v4 and Unix-time-ordered v7, plus parsing and
 * inspection. Randomness comes from crypto.getRandomValues (available on
 * http:// pages too); crypto.randomUUID is used for v4 when present.
 * No DOM; loadable in Node, workers and the browser.
 */

const HEX = [];
for (let i = 0; i < 256; i++) HEX.push((i + 0x100).toString(16).slice(1));

function cryptoObj() {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
  if (!c || typeof c.getRandomValues !== 'function') throw new Error('No secure random number generator is available in this browser.');
  return c;
}

// Random bytes are drawn in pools to keep generating 10 000 UUIDs fast.
let pool = new Uint8Array(0);
let poolPos = 0;
function randomBytes(n) {
  if (poolPos + n > pool.length) {
    pool = new Uint8Array(Math.max(4096, n));
    cryptoObj().getRandomValues(pool);
    poolPos = 0;
  }
  const out = pool.slice(poolPos, poolPos + n);
  // Never reuse random bytes.
  pool.fill(0, poolPos, poolPos + n);
  poolPos += n;
  return out;
}

function stringify(b) {
  return HEX[b[0]] + HEX[b[1]] + HEX[b[2]] + HEX[b[3]] + '-' + HEX[b[4]] + HEX[b[5]] + '-' +
    HEX[b[6]] + HEX[b[7]] + '-' + HEX[b[8]] + HEX[b[9]] + '-' +
    HEX[b[10]] + HEX[b[11]] + HEX[b[12]] + HEX[b[13]] + HEX[b[14]] + HEX[b[15]];
}

/** Version 4: 122 random bits. opts.native=false forces the getRandomValues path. */
function v4(opts) {
  const c = cryptoObj();
  if ((!opts || opts.native !== false) && typeof c.randomUUID === 'function') return c.randomUUID();
  const b = randomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40; // version 4
  b[8] = (b[8] & 0x3f) | 0x80; // variant 10xx (RFC 9562)
  return stringify(b);
}

/*
 * Version 7: 48-bit Unix ms timestamp, 4-bit version, 12-bit rand_a used as
 * a counter (RFC 9562 section 6.2, method 1), 2-bit variant, 62 random bits.
 * Within one millisecond the counter increments so values stay strictly
 * increasing; if it overflows, the timestamp is advanced by 1 ms. If the
 * clock goes backwards the last timestamp is kept (still monotonic).
 */
const v7State = { ms: -1, counter: 0 };
function v7(nowMs) {
  let ms = Math.floor(nowMs === undefined ? Date.now() : nowMs);
  const b = randomBytes(16);
  if (ms > v7State.ms) {
    v7State.ms = ms;
    v7State.counter = ((b[6] & 0x07) << 8) | b[7]; // random start, top bit 0 leaves room to count
  } else {
    ms = v7State.ms;
    v7State.counter++;
    if (v7State.counter > 0xfff) {
      ms = ++v7State.ms;
      v7State.counter = ((b[6] & 0x07) << 8) | b[7];
    }
  }
  // 48-bit big-endian timestamp (safe: ms < 2^48 until year 10889).
  const hi = Math.floor(ms / 4294967296);
  const lo = ms >>> 0;
  b[0] = (hi >>> 8) & 0xff;
  b[1] = hi & 0xff;
  b[2] = lo >>> 24;
  b[3] = (lo >>> 16) & 0xff;
  b[4] = (lo >>> 8) & 0xff;
  b[5] = lo & 0xff;
  b[6] = 0x70 | (v7State.counter >>> 8);
  b[7] = v7State.counter & 0xff;
  b[8] = (b[8] & 0x3f) | 0x80;
  return stringify(b);
}

/** Apply display options to a canonical lowercase UUID. */
function formatUuid(u, opts) {
  opts = opts || {};
  let s = opts.hyphens === false ? u.replace(/-/g, '') : u;
  if (opts.uppercase) s = s.toUpperCase();
  if (opts.braces) s = '{' + s + '}';
  return s;
}

const MAX_COUNT = 10000;

/**
 * Generate `count` UUIDs. opts: { version: 4 | 7, uppercase, hyphens, braces }.
 * Throws RangeError for a count outside 1..10000.
 */
function generate(count, opts) {
  opts = opts || {};
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n > MAX_COUNT) {
    throw new RangeError('Count must be a whole number from 1 to ' + MAX_COUNT.toLocaleString('en-US') + '.');
  }
  const make = Number(opts.version) === 7 ? () => v7() : () => v4();
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = formatUuid(make(), opts);
  return out;
}

const VARIANTS = {
  ncs: 'NCS (reserved, backward compatibility)',
  rfc: 'RFC 9562 / RFC 4122 (10xx)',
  microsoft: 'Microsoft (reserved, backward compatibility)',
  future: 'Reserved for future definition',
};
const VERSION_NAMES = {
  1: 'Gregorian time-based',
  2: 'DCE Security',
  3: 'Name-based (MD5)',
  4: 'Random',
  5: 'Name-based (SHA-1)',
  6: 'Reordered Gregorian time-based',
  7: 'Unix Epoch time-based',
  8: 'Custom',
};

// Difference between the Gregorian epoch (1582-10-15) and the Unix epoch, in 100 ns ticks.
const GREGORIAN_OFFSET = 122192928000000000n;

/**
 * Parse and describe a UUID. Accepts hyphenated or plain 32 hex digits,
 * optional braces and an optional "urn:uuid:" prefix, any case.
 * Returns { valid: false, error } or
 * { valid: true, canonical, version, versionName, variant, variantName, timestampMs?, nil?, max? }.
 */
function inspect(input) {
  let s = String(input === undefined || input === null ? '' : input).trim();
  if (!s) return { valid: false, error: 'Enter a UUID to inspect.' };
  s = s.replace(/^urn:uuid:/i, '');
  if (/^\{.*\}$/.test(s)) s = s.slice(1, -1);
  let hex;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) hex = s.replace(/-/g, '');
  else if (/^[0-9a-f]{32}$/i.test(s)) hex = s;
  else {
    const bad = s.replace(/-/g, '').search(/[^0-9a-f]/i);
    if (bad !== -1) return { valid: false, error: 'Not a UUID: "' + s.replace(/-/g, '')[bad] + '" is not a hexadecimal digit.' };
    return { valid: false, error: 'Not a UUID: expected 32 hexadecimal digits (8-4-4-4-12), got ' + s.replace(/-/g, '').length + '.' };
  }
  hex = hex.toLowerCase();
  const canonical = hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
  const res = { valid: true, canonical };
  if (/^0{32}$/.test(hex)) return Object.assign(res, { nil: true, version: null, versionName: 'Nil UUID', variant: null, variantName: '—' });
  if (/^f{32}$/.test(hex)) return Object.assign(res, { max: true, version: null, versionName: 'Max UUID', variant: null, variantName: '—' });
  const v = parseInt(hex[16], 16);
  let variant;
  if ((v & 0x8) === 0) variant = 'ncs';
  else if ((v & 0xc) === 0x8) variant = 'rfc';
  else if ((v & 0xe) === 0xc) variant = 'microsoft';
  else variant = 'future';
  res.variant = variant;
  res.variantName = VARIANTS[variant];
  const version = parseInt(hex[12], 16);
  res.version = version;
  if (variant !== 'rfc') {
    res.versionName = 'Not defined for this variant';
    return res;
  }
  res.versionName = VERSION_NAMES[version] || 'Unknown (not defined by RFC 9562)';
  if (version === 7) {
    res.timestampMs = parseInt(hex.slice(0, 12), 16);
  } else if (version === 1 || version === 6) {
    // 60-bit count of 100 ns intervals since 1582-10-15.
    const t = version === 1
      ? BigInt('0x' + hex.slice(13, 16) + hex.slice(8, 12) + hex.slice(0, 8))
      : BigInt('0x' + hex.slice(0, 12) + hex.slice(13, 16));
    res.timestampMs = Number((t - GREGORIAN_OFFSET) / 10000n);
  }
  return res;
}

export { v4, v7, generate, formatUuid, inspect, MAX_COUNT, v7State as _v7State };
