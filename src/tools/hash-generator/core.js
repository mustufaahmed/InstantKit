// @ts-nocheck -- ESM port of the original, tested hash-generator core (js/core); logic unchanged.
/*
 * MD5 (RFC 1321) and SHA-256 (FIPS 180-4), implemented here so they work
 * everywhere (crypto.subtle is missing on non-secure http:// pages and has no
 * MD5 at all). Both are incremental: update() can be called with any chunk
 * sizes, so large files are hashed in pieces. No DOM; loadable in Node,
 * in Web Workers and the browser.
 */

/* ------------------------------------------------------------------ */
/* MD5                                                                  */
/* ------------------------------------------------------------------ */

// Per-round shift amounts and constants K[i] = floor(abs(sin(i + 1)) * 2^32).
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const MD5_K = new Int32Array(64);
for (let i = 0; i < 64; i++) MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;

class MD5 {
  constructor() {
    this.h = new Int32Array([0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476]);
    this.buf = new Uint8Array(64);
    this.bufLen = 0;
    this.bytes = 0; // total length (Number is exact up to 2^53 bytes)
    this.w = new Int32Array(16);
    this.done = false;
  }

  block(data, off) {
    const w = this.w;
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      w[i] = data[j] | (data[j + 1] << 8) | (data[j + 2] << 16) | (data[j + 3] << 24);
    }
    const h = this.h;
    let a = h[0];
    let b = h[1];
    let c = h[2];
    let d = h[3];
    for (let i = 0; i < 64; i++) {
      let f;
      let g;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) & 15; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) & 15; }
      else { f = c ^ (b | ~d); g = (7 * i) & 15; }
      const t = d;
      d = c;
      c = b;
      const x = (a + f + MD5_K[i] + w[g]) | 0;
      b = (b + ((x << MD5_S[i]) | (x >>> (32 - MD5_S[i])))) | 0;
      a = t;
    }
    h[0] = (h[0] + a) | 0;
    h[1] = (h[1] + b) | 0;
    h[2] = (h[2] + c) | 0;
    h[3] = (h[3] + d) | 0;
  }

  update(data) {
    if (this.done) throw new Error('Hash already finalized');
    data = toBytes(data);
    feed(this, data);
    return this;
  }

  digest() {
    if (this.done) throw new Error('Hash already finalized');
    const bits = this.bytes * 8;
    const padLen = ((this.bufLen < 56 ? 56 : 120) - this.bufLen);
    const pad = new Uint8Array(padLen + 8);
    pad[0] = 0x80;
    // Length in bits, 64-bit little-endian.
    const lo = bits % 4294967296;
    const hi = Math.floor(bits / 4294967296);
    for (let i = 0; i < 4; i++) {
      pad[padLen + i] = (lo >>> (8 * i)) & 0xff;
      pad[padLen + 4 + i] = (hi >>> (8 * i)) & 0xff;
    }
    feed(this, pad);
    this.done = true;
    const out = new Uint8Array(16);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) out[i * 4 + j] = (this.h[i] >>> (8 * j)) & 0xff;
    }
    return out;
  }
}

/* ------------------------------------------------------------------ */
/* SHA-256                                                              */
/* ------------------------------------------------------------------ */

const SHA_K = new Int32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

class SHA256 {
  constructor() {
    this.h = new Int32Array([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ]);
    this.buf = new Uint8Array(64);
    this.bufLen = 0;
    this.bytes = 0;
    this.w = new Int32Array(64);
    this.done = false;
  }

  block(data, off) {
    const w = this.w;
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      w[i] = (data[j] << 24) | (data[j + 1] << 16) | (data[j + 2] << 8) | data[j + 3];
    }
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15];
      const y = w[i - 2];
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    const h = this.h;
    let a = h[0];
    let b = h[1];
    let c = h[2];
    let d = h[3];
    let e = h[4];
    let f = h[5];
    let g = h[6];
    let k = h[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (k + S1 + ch + SHA_K[i] + w[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      k = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h[0] = (h[0] + a) | 0;
    h[1] = (h[1] + b) | 0;
    h[2] = (h[2] + c) | 0;
    h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0;
    h[5] = (h[5] + f) | 0;
    h[6] = (h[6] + g) | 0;
    h[7] = (h[7] + k) | 0;
  }

  update(data) {
    if (this.done) throw new Error('Hash already finalized');
    feed(this, toBytes(data));
    return this;
  }

  digest() {
    if (this.done) throw new Error('Hash already finalized');
    const bits = this.bytes * 8;
    const padLen = ((this.bufLen < 56 ? 56 : 120) - this.bufLen);
    const pad = new Uint8Array(padLen + 8);
    pad[0] = 0x80;
    // Length in bits, 64-bit big-endian.
    const lo = bits % 4294967296;
    const hi = Math.floor(bits / 4294967296);
    for (let i = 0; i < 4; i++) {
      pad[padLen + 3 - i] = (hi >>> (8 * i)) & 0xff;
      pad[padLen + 7 - i] = (lo >>> (8 * i)) & 0xff;
    }
    feed(this, pad);
    this.done = true;
    const out = new Uint8Array(32);
    for (let i = 0; i < 8; i++) {
      out[i * 4] = this.h[i] >>> 24;
      out[i * 4 + 1] = (this.h[i] >>> 16) & 0xff;
      out[i * 4 + 2] = (this.h[i] >>> 8) & 0xff;
      out[i * 4 + 3] = this.h[i] & 0xff;
    }
    return out;
  }
}

/** Shared block buffering for both algorithms (64-byte blocks). */
function feed(st, data) {
  let off = 0;
  const len = data.length;
  st.bytes += len;
  if (st.bufLen) {
    const take = Math.min(64 - st.bufLen, len);
    st.buf.set(data.subarray(0, take), st.bufLen);
    st.bufLen += take;
    off = take;
    if (st.bufLen < 64) return;
    st.block(st.buf, 0);
    st.bufLen = 0;
  }
  for (; off + 64 <= len; off += 64) st.block(data, off);
  if (off < len) {
    st.buf.set(data.subarray(off), 0);
    st.bufLen = len - off;
  }
}

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

function utf8(text) {
  return new TextEncoder().encode(text);
}

/** Accepts a string (hashed as UTF-8), ArrayBuffer, typed array or DataView. */
function toBytes(data) {
  if (typeof data === 'string') return utf8(data);
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  throw new TypeError('Expected a string, ArrayBuffer or typed array');
}

function toHex(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
  return s;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toBase64(bytes) {
  let s = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    s += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    s += B64[n >> 18] + B64[(n >> 12) & 63] + '==';
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    s += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + '=';
  }
  return s;
}

function md5(data) { return new MD5().update(data).digest(); }
function sha256(data) { return new SHA256().update(data).digest(); }

function hasSubtle() { return !!subtle(); }

function subtle() {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
  return c && c.subtle && typeof c.subtle.digest === 'function' ? c.subtle : null;
}

/**
 * SHA-256 of a whole buffer: crypto.subtle (native, fast) when available,
 * otherwise the implementation above. Both give identical results.
 */
async function sha256Fast(data) {
  const bytes = toBytes(data);
  const s = subtle();
  if (s) {
    try {
      return new Uint8Array(await s.digest('SHA-256', bytes));
    } catch (e) {
      // Fall through to the portable implementation.
    }
  }
  return sha256(bytes);
}

/** Both digests of one in-memory input: { md5, sha256 } as Uint8Arrays. */
async function digestAll(data) {
  const bytes = toBytes(data);
  return { md5: md5(bytes), sha256: await sha256Fast(bytes) };
}

const CHUNK = 4 * 1024 * 1024;
const SUBTLE_LIMIT = 256 * 1024 * 1024;

/**
 * Hash a Blob/File in chunks: { md5, sha256, bytes, native }.
 * opts: { onProgress(fraction), chunkSize, subtleLimit, isCancelled() }.
 * Files up to subtleLimit are read whole so SHA-256 can use crypto.subtle;
 * larger files are streamed through both portable implementations so
 * memory use stays at one chunk.
 */
async function hashBlob(blob, opts) {
  opts = opts || {};
  const chunk = opts.chunkSize || CHUNK;
  const limit = opts.subtleLimit === undefined ? SUBTLE_LIMIT : opts.subtleLimit;
  const size = blob.size;
  const progress = opts.onProgress || function () {};
  const m = new MD5();
  if (subtle() && size <= limit) {
    const all = new Uint8Array(await blob.arrayBuffer());
    for (let off = 0; off < size; off += chunk) {
      m.update(all.subarray(off, Math.min(size, off + chunk)));
      progress(Math.min(size, off + chunk) / size * 0.9);
      if (opts.isCancelled && opts.isCancelled()) throw new Error('cancelled');
    }
    const sha = await sha256Fast(all);
    progress(1);
    return { md5: m.digest(), sha256: sha, bytes: size, native: true };
  }
  const s = new SHA256();
  for (let off = 0; off < size; off += chunk) {
    const part = new Uint8Array(await blob.slice(off, Math.min(size, off + chunk)).arrayBuffer());
    m.update(part);
    s.update(part);
    progress(Math.min(size, off + chunk) / size);
    if (opts.isCancelled && opts.isCancelled()) throw new Error('cancelled');
  }
  progress(1);
  return { md5: m.digest(), sha256: s.digest(), bytes: size, native: false };
}

/**
 * Format a digest. format: 'hex' (default) | 'base64'; upper: uppercase hex.
 */
function format(bytes, fmt, upper) {
  if (fmt === 'base64') return toBase64(bytes);
  const h = toHex(bytes);
  return upper ? h.toUpperCase() : h;
}

/**
 * Compare an expected hash (hex in any case, or Base64; surrounding
 * whitespace and an "algo:" or "algo-" prefix are ignored) with digests.
 * Returns the name of the matching algorithm, or null.
 */
function compare(expected, digests) {
  let e = String(expected).trim().replace(/^(md5|sha-?256)\s*[:=-]\s*/i, '').replace(/\s+/g, '');
  if (!e) return null;
  for (const name of Object.keys(digests)) {
    const d = digests[name];
    if (e.toLowerCase() === toHex(d)) return name;
    if (e.replace(/=+$/, '') === toBase64(d).replace(/=+$/, '')) return name;
  }
  return null;
}

export { MD5, SHA256, md5, sha256, sha256Fast, digestAll, hashBlob, toHex, toBase64, toBytes, utf8, format, compare, hasSubtle };

/**
 * Worker / main-thread entry point (same work the original hash worker did).
 * payload: { text } (hashed as UTF-8) | { blob } (hashed in chunks with progress).
 * Returns { md5: Uint8Array, sha256: Uint8Array, bytes, native }.
 */
export async function hashPayload(payload, onProgress, isCancelled) {
  if (payload && payload.blob) {
    let last = -1;
    return hashBlob(payload.blob, {
      onProgress(f) {
        const pct = Math.floor(f * 100);
        if (pct !== last) { last = pct; if (onProgress) onProgress(f); }
      },
      isCancelled,
    });
  }
  const bytes = utf8(String(payload && payload.text !== undefined ? payload.text : ''));
  const d = await digestAll(bytes);
  return { md5: d.md5, sha256: d.sha256, bytes: bytes.length, native: hasSubtle() };
}
