// @ts-check
/**
 * Base64 / Base64URL encoding of Unicode text (UTF-8). No DOM; runs in the page, workers and Node.
 */

const CHUNK = 0x8000;

/** @param {Uint8Array} bytes */
function bytesToBinary(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    s += String.fromCharCode.apply(null, /** @type {any} */ (bytes.subarray(i, i + CHUNK)));
  }
  return s;
}

/**
 * Encode text as Base64.
 * @param {string} text
 * @param {{ urlSafe?: boolean, padding?: boolean, wrap?: number }} [opts]
 *   urlSafe: Base64URL alphabet; padding: keep '=' (default true); wrap: line length (0 = none)
 */
export function encode(text, opts = {}) {
  let b64 = btoa(bytesToBinary(new TextEncoder().encode(text)));
  if (opts.urlSafe) b64 = b64.replace(/\+/g, '-').replace(/\//g, '_');
  if (opts.padding === false) b64 = b64.replace(/=+$/, '');
  if (opts.wrap && opts.wrap > 0) b64 = b64.replace(new RegExp('(.{' + opts.wrap + '})(?=.)', 'g'), '$1\n');
  return b64;
}

export class Base64Error extends Error {
  /** @param {string} message @param {number} [pos] */
  constructor(message, pos) {
    super(message);
    this.name = 'Base64Error';
    this.pos = pos;
  }
}

/**
 * Decode Base64 or Base64URL (either alphabet, padding optional, whitespace ignored) to bytes.
 * Throws Base64Error with a helpful message for invalid input.
 * @param {string} input
 */
export function decodeToBytes(input) {
  const bad = /[^A-Za-z0-9+/\-_=\s]/.exec(input);
  if (bad) {
    const ch = bad[0];
    const code = /** @type {number} */ (ch.codePointAt(0)).toString(16).toUpperCase().padStart(4, '0');
    throw new Base64Error("Invalid character '" + ch + "' (U+" + code + ') at position ' + (bad.index + 1), bad.index);
  }
  let s = input.replace(/\s+/g, '');
  if (/[+/]/.test(s) && /[-_]/.test(s)) throw new Base64Error('Input mixes the standard (+ /) and URL-safe (- _) alphabets');
  const firstPad = s.indexOf('=');
  if (firstPad !== -1) {
    if (!/^=+$/.test(s.slice(firstPad)) || s.length - firstPad > 2) {
      throw new Base64Error("Padding '=' can only appear at the end (at most two)", firstPad);
    }
    if (s.length % 4 !== 0) throw new Base64Error('Incorrect padding: length with padding must be a multiple of 4');
    s = s.slice(0, firstPad);
  }
  if (s.length % 4 === 1) throw new Base64Error('Invalid length: ' + s.length + ' characters cannot be valid Base64 (one character too many or too few)');
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  s += '='.repeat((4 - (s.length % 4)) % 4);
  let bin;
  try {
    bin = atob(s);
  } catch (e) {
    throw new Base64Error('Invalid Base64 input');
  }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Decode Base64 / Base64URL to UTF-8 text. @param {string} input */
export function decode(input) {
  const bytes = decodeToBytes(input);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (e) {
    throw new Base64Error('Decoded data is not valid UTF-8 text (' + bytes.length + ' bytes of binary data)');
  }
}
