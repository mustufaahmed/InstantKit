// @ts-check
/**
 * JSON Web Token decoding (RFC 7519 / RFC 7515 / RFC 7516). Decodes only: the signature is
 * NEVER verified, so a decoded token proves nothing about its authenticity. No DOM; runs in Node.
 */

export class JwtError extends Error {
  /** pos: character offset in the (trimmed) token, when known; partial: what could be decoded. */
  constructor(message, pos, partial) {
    super(message);
    this.name = 'JwtError';
    this.pos = pos;
    this.partial = partial || null;
  }
}

/** Remove surrounding whitespace, quotes and an "Authorization: Bearer" prefix. */
export function clean(input) {
  let s = String(input).trim();
  s = s.replace(/^(authorization\s*:\s*)?bearer\s+/i, '');
  if (s.length > 1 && ((s[0] === '"' && s[s.length - 1] === '"') || (s[0] === "'" && s[s.length - 1] === "'"))) s = s.slice(1, -1);
  return s.trim();
}

function base64UrlToBytes(seg, name, offset) {
  const bad = /[^A-Za-z0-9_-]/.exec(seg);
  if (bad) {
    const ch = bad[0];
    let hint = '';
    if (ch === '+' || ch === '/') hint = ' (standard Base64 character; JWTs use base64url: - and _ instead of + and /)';
    else if (ch === '=') hint = ' (JWTs use unpadded base64url; padding is not allowed)';
    else if (/\s/.test(ch)) hint = ' (whitespace inside the token)';
    throw new JwtError('Invalid base64url in the ' + name + " at position " + (offset + bad.index + 1) + ": '" + ch + "'" + hint, offset + bad.index);
  }
  if (seg.length % 4 === 1) throw new JwtError('Invalid base64url in the ' + name + ': length ' + seg.length + ' is impossible (the segment is truncated or has an extra character)', offset + seg.length - 1);
  const b64 = seg.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (seg.length % 4)) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function decodeJsonSegment(seg, name, offset) {
  if (!seg) throw new JwtError('The ' + name + ' segment is empty', offset);
  const bytes = base64UrlToBytes(seg, name, offset);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (e) {
    throw new JwtError('The ' + name + ' is not valid UTF-8 text after base64url decoding', offset);
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch (e) {
    throw new JwtError('The ' + name + ' is not valid JSON: ' + /** @type {Error} */ (e).message, offset, { text });
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new JwtError('The ' + name + ' must be a JSON object, found ' + (Array.isArray(value) ? 'an array' : value === null ? 'null' : typeof value), offset, { text });
  }
  return { value, text };
}

/**
 * Decode a compact JWS (3 segments) or the protected header of a JWE (5 segments).
 * Returns { kind: 'JWS'|'JWE', header, headerText, payload, payloadText, signature, parts, warnings }.
 * Throws JwtError for malformed tokens (with .partial.header when the header decoded).
 */
export function decode(input) {
  const token = clean(input);
  if (!token) throw new JwtError('Token is empty. Paste a JWT (three base64url segments separated by dots).');
  const parts = token.split('.');
  const offsets = [];
  let o = 0;
  parts.forEach((p) => { offsets.push(o); o += p.length + 1; });
  const warnings = [];

  if (parts.length === 5) {
    const h = decodeJsonSegment(parts[0], 'header', 0);
    warnings.push('This is an encrypted token (JWE, 5 segments). Only the protected header can be read; the payload is encrypted and needs the recipient\u2019s key to decrypt.');
    return { kind: 'JWE', token, header: h.value, headerText: h.text, payload: null, payloadText: null, signature: null, parts, warnings };
  }
  if (parts.length !== 3) {
    throw new JwtError('A JWT has 3 segments separated by dots (header.payload.signature), or 5 for an encrypted JWE; this input has ' +
      parts.length + (parts.length === 1 ? ' segment (no dots)' : ' segments'), parts.length > 3 ? offsets[3] - 1 : undefined);
  }

  const h = decodeJsonSegment(parts[0], 'header', offsets[0]);
  let p;
  try {
    p = decodeJsonSegment(parts[1], 'payload', offsets[1]);
  } catch (e) {
    if (e instanceof JwtError) e.partial = Object.assign({ header: h.value, headerText: h.text }, e.partial);
    throw e;
  }
  if (parts[2] && /[^A-Za-z0-9_-]/.test(parts[2])) {
    const i = parts[2].search(/[^A-Za-z0-9_-]/);
    throw new JwtError('Invalid base64url in the signature at position ' + (offsets[2] + i + 1) + ": '" + parts[2][i] + "'", offsets[2] + i,
      { header: h.value, headerText: h.text, payload: p.value, payloadText: p.text });
  }

  const alg = h.value.alg;
  if (typeof alg === 'string' && alg.toLowerCase() === 'none') {
    warnings.push('alg is "none": this is an unsecured token with no signature. Never accept such tokens for authentication.' +
      (parts[2] ? ' (It still carries a signature segment, which is suspicious.)' : ''));
  } else if (alg === undefined) {
    warnings.push('The header has no "alg" parameter, which RFC 7515 requires.');
  } else if (!parts[2]) {
    warnings.push('The signature segment is empty, but alg is "' + alg + '".');
  }
  if (h.value.crit !== undefined) warnings.push('The header lists critical extensions (crit: ' + JSON.stringify(h.value.crit) + ') that a verifier must understand.');

  return { kind: 'JWS', token, header: h.value, headerText: h.text, payload: p.value, payloadText: p.text, signature: parts[2], parts, warnings };
}

const TIME_CLAIMS = [
  { key: 'exp', label: 'Expires (exp)' },
  { key: 'nbf', label: 'Not before (nbf)' },
  { key: 'iat', label: 'Issued at (iat)' },
];

/**
 * NumericDate claims (seconds since the epoch, may be fractional).
 * Returns [{ key, label, value, ms|null, error|null, note|null }].
 */
export function timeClaims(payload) {
  const out = [];
  if (!payload) return out;
  TIME_CLAIMS.forEach((c) => {
    if (!(c.key in payload)) return;
    const v = payload[c.key];
    /** @type {{ key: string, label: string, value: any, ms: number | null, error: string | null, note: string | null }} */
    const row = { key: c.key, label: c.label, value: v, ms: null, error: null, note: null };
    if (typeof v !== 'number' || !isFinite(v)) {
      row.error = 'Not a NumericDate: must be a number of seconds since 1970-01-01 UTC, found ' + JSON.stringify(v);
    } else {
      const ms = v * 1000;
      if (!isFinite(new Date(ms).getTime())) row.error = 'Out of the representable date range';
      else {
        row.ms = ms;
        if (Math.abs(v) >= 1e11) row.note = 'Unusually large: this looks like milliseconds, but JWT times are in seconds';
      }
    }
    out.push(row);
  });
  return out;
}

/**
 * Overall validity at time `now` (ms). Returns { state: 'expired'|'notyet'|'active'|'noexp', label }.
 */
export function status(payload, now) {
  const exp = payload && typeof payload.exp === 'number' && isFinite(payload.exp) ? payload.exp * 1000 : null;
  const nbf = payload && typeof payload.nbf === 'number' && isFinite(payload.nbf) ? payload.nbf * 1000 : null;
  if (exp !== null && now >= exp) return { state: 'expired', label: 'Expired' };
  if (nbf !== null && now < nbf) return { state: 'notyet', label: 'Not yet valid' };
  if (exp !== null) return { state: 'active', label: 'Active' };
  return { state: 'noexp', label: 'No expiry' };
}

/** @type {[string, number][]} */
const UNITS = [
  ['year', 365 * 86400000],
  ['month', 30 * 86400000],
  ['day', 86400000],
  ['hour', 3600000],
  ['minute', 60000],
  ['second', 1000],
];

/** "in 3 hours", "2 days ago", "just now". */
export function relative(ms, now) {
  const diff = ms - now;
  const abs = Math.abs(diff);
  if (abs < 1000) return 'just now';
  for (const [name, size] of UNITS) {
    if (abs >= size) {
      const n = Math.floor(abs / size);
      const s = n + ' ' + name + (n === 1 ? '' : 's');
      return diff > 0 ? 'in ' + s : s + ' ago';
    }
  }
  return 'just now';
}

/** "2018-01-18 01:30:22 UTC" (milliseconds shown only when present). */
export function utcString(ms) {
  const iso = new Date(ms).toISOString();
  return iso.replace('T', ' ').replace(/\.000Z$/, 'Z').replace(/Z$/, ' UTC');
}

