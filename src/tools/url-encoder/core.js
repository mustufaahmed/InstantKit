// @ts-check
/**
 * URL percent-encoding and decoding with precise error reporting, plus URL parsing into
 * components. Text is UTF-8 (WHATWG URL Standard). No DOM; runs in the page and in Node.
 * Nothing here ever navigates or fetches.
 *
 * Modes:
 *   component  encodeURIComponent / decodeURIComponent
 *   full       encodeURI / decodeURI (reserved characters ; / ? : @ & = + $ , # stay as they are)
 *   form       application/x-www-form-urlencoded (space <-> '+'), as URLSearchParams does
 */

/** @typedef {'component' | 'full' | 'form'} Mode */

/** @type {Mode[]} */
export const MODES = ['component', 'full', 'form'];

export class UrlCodecError extends Error {
  /** @param {string} message @param {number} [pos] @param {number} [length] */
  constructor(message, pos, length) {
    super(message);
    this.name = 'UrlCodecError';
    this.pos = pos;
    this.length = length || 1;
  }
}

/** @param {string} s */
function findLoneSurrogate(s) {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) { i++; continue; }
      return i;
    }
    if (c >= 0xdc00 && c <= 0xdfff) return i;
  }
  return -1;
}

/** @param {string} text @param {Mode} [mode] */
export function encode(text, mode = 'component') {
  const lone = findLoneSurrogate(text);
  if (lone !== -1) {
    throw new UrlCodecError('Cannot encode: unpaired surrogate U+' + text.charCodeAt(lone).toString(16).toUpperCase() +
      ' at position ' + (lone + 1) + ' is not a valid Unicode character', lone);
  }
  if (mode === 'full') return encodeURI(text);
  if (mode === 'form') {
    // The URL Standard's urlencoded serializer: only * - . _ and alphanumerics stay, space becomes '+'.
    return new URLSearchParams([['', text]]).toString().slice(1);
  }
  return encodeURIComponent(text);
}

const HEX = /^[0-9A-Fa-f]{2}$/;
const RESERVED_FULL = new Set(';/?:@&=+$,#'.split('').map((c) => c.charCodeAt(0)));

/** Expected UTF-8 continuation count and allowed range of the 2nd byte for a lead byte, or null. @param {number} b */
function utf8Lead(b) {
  if (b >= 0xc2 && b <= 0xdf) return { need: 1, lo: 0x80, hi: 0xbf };
  if (b === 0xe0) return { need: 2, lo: 0xa0, hi: 0xbf };
  if ((b >= 0xe1 && b <= 0xec) || b === 0xee || b === 0xef) return { need: 2, lo: 0x80, hi: 0xbf };
  if (b === 0xed) return { need: 2, lo: 0x80, hi: 0x9f };
  if (b === 0xf0) return { need: 3, lo: 0x90, hi: 0xbf };
  if (b >= 0xf1 && b <= 0xf3) return { need: 3, lo: 0x80, hi: 0xbf };
  if (b === 0xf4) return { need: 3, lo: 0x80, hi: 0x8f };
  return null;
}

/** @param {number} b */
function hex2(b) { return '%' + b.toString(16).toUpperCase().padStart(2, '0'); }

/**
 * Decode percent-escapes. Throws UrlCodecError with the 0-based position of the first
 * malformed escape or invalid UTF-8 sequence (and a 1-based position in the message).
 * @param {string} text @param {Mode} [mode]
 */
export function decode(text, mode = 'component') {
  const src = mode === 'form' ? text.replace(/\+/g, ' ') : text;
  let out = '';
  let i = 0;
  const n = src.length;
  /** Read one escape. @param {number} at */
  const readByte = (at) => {
    const h = src.slice(at + 1, at + 3);
    if (!HEX.test(h)) {
      const shown = src.slice(at, at + 3);
      throw new UrlCodecError("Malformed percent-escape '" + shown + "' at position " + (at + 1) +
        ": '%' must be followed by two hexadecimal digits" + (mode === 'form' || mode === 'component' ? ' (encode a literal % as %25)' : ''), at, shown.length);
    }
    return parseInt(h, 16);
  };
  while (i < n) {
    const pct = src.indexOf('%', i);
    if (pct === -1) { out += src.slice(i); break; }
    out += src.slice(i, pct);
    i = pct;
    const b0 = readByte(i);
    if (b0 < 0x80) {
      if (mode === 'full' && RESERVED_FULL.has(b0)) out += src.slice(i, i + 3);
      else out += String.fromCharCode(b0);
      i += 3;
      continue;
    }
    const lead = utf8Lead(b0);
    if (!lead) {
      throw new UrlCodecError("Invalid UTF-8: byte '" + hex2(b0) + "' at position " + (i + 1) +
        (b0 >= 0x80 && b0 <= 0xbf ? ' is a continuation byte without a lead byte' : ' can never appear in UTF-8'), i, 3);
    }
    const start = i;
    let cp = b0 & (0xff >> (lead.need + 2));
    let j = i + 3;
    for (let k = 0; k < lead.need; k++) {
      const lo = k === 0 ? lead.lo : 0x80;
      const hi = k === 0 ? lead.hi : 0xbf;
      if (src[j] !== '%') {
        throw new UrlCodecError("Incomplete UTF-8 sequence '" + src.slice(start, j) + "' at position " + (start + 1) +
          ': expected ' + (lead.need + 1) + ' bytes, found ' + (k + 1), start, j - start);
      }
      const b = readByte(j);
      if (b < lo || b > hi) {
        throw new UrlCodecError("Invalid UTF-8 sequence '" + src.slice(start, j + 3) + "' at position " + (start + 1) +
          (b >= 0x80 && b <= 0xbf ? ' (overlong encoding, surrogate half or code point above U+10FFFF)' : ': expected ' + (lead.need + 1) + ' bytes, found ' + (k + 1)), start, j + 3 - start);
      }
      cp = (cp << 6) | (b & 0x3f);
      j += 3;
    }
    out += String.fromCodePoint(cp);
    i = j;
  }
  return out;
}

/**
 * @typedef {Object} ParsedUrl
 * @property {string} href @property {string} protocol @property {string} username @property {string} password
 * @property {string} hostname @property {string} port @property {string} host @property {string} origin
 * @property {string} pathname @property {string} pathDecoded @property {string} search @property {string} hash
 * @property {string} hashDecoded @property {{ key: string, value: string }[]} params
 */

/**
 * Split an absolute URL into its parts with the WHATWG URL parser (no network access).
 * Throws UrlCodecError when the text is not an absolute URL.
 * @param {string} text
 * @returns {ParsedUrl}
 */
export function parse(text) {
  const s = String(text).trim();
  let u;
  try {
    u = new URL(s);
  } catch (e) {
    throw new UrlCodecError('Not a valid absolute URL' + (/^[a-z][a-z0-9+.-]*:/i.test(s) ? '' : ' (it needs a scheme such as https://)'), 0);
  }
  /** @param {string} v */
  const safe = (v) => { try { return decode(v, 'component'); } catch (e) { return v; } };
  /** @type {{ key: string, value: string }[]} */
  const params = [];
  u.searchParams.forEach((value, key) => params.push({ key, value }));
  return {
    href: u.href,
    protocol: u.protocol,
    username: safe(u.username),
    password: u.password ? safe(u.password) : '',
    hostname: u.hostname,
    port: u.port,
    host: u.host,
    origin: u.origin,
    pathname: u.pathname,
    pathDecoded: safe(u.pathname),
    search: u.search,
    hash: u.hash,
    hashDecoded: safe(u.hash.slice(1)),
    params,
  };
}
