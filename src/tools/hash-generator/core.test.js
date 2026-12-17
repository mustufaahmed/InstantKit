import { test } from 'node:test';
import assert from 'node:assert/strict';
import nodeCrypto from 'node:crypto';
import * as H from './core.js';

const md5Hex = (d) => H.toHex(H.md5(d));
const shaHex = (d) => H.toHex(H.sha256(d));
const ref = (algo, d) => nodeCrypto.createHash(algo).update(d).digest('hex');

// RFC 1321, appendix A.5 (MD5 test suite).
test('MD5: RFC 1321 test suite', () => {
  const v = [
    ['', 'd41d8cd98f00b204e9800998ecf8427e'],
    ['a', '0cc175b9c0f1b6a831c399e269772661'],
    ['abc', '900150983cd24fb0d6963f7d28e17f72'],
    ['message digest', 'f96b697d7cb7938d525a2f31aaf161d0'],
    ['abcdefghijklmnopqrstuvwxyz', 'c3fcd3d76192e4007dfb496cca67e13b'],
    ['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', 'd174ab98d277d9f5a5611c2c9f419d9f'],
    ['12345678901234567890123456789012345678901234567890123456789012345678901234567890', '57edf4a22be3c955ac49da2e2107b67a'],
  ];
  for (const [input, hex] of v) assert.equal(md5Hex(input), hex, JSON.stringify(input));
});

// FIPS 180-4 / NIST CSRC "SHA256.pdf" example values and the NIST short/long message vectors.
test('SHA-256: FIPS/NIST test vectors', () => {
  assert.equal(shaHex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(shaHex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(shaHex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  assert.equal(shaHex('abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu'),
    'cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1');
  assert.equal(shaHex('a'.repeat(1000000)), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
});

test('MD5: one million "a" (reference value)', () => {
  assert.equal(md5Hex('a'.repeat(1000000)), '7707d6ae4e027c70eea2a935c2296f21');
});

test('Unicode text is hashed as UTF-8', () => {
  const s = 'Grüße 世界 👋';
  assert.equal(md5Hex(s), ref('md5', Buffer.from(s, 'utf8')));
  assert.equal(shaHex(s), ref('sha256', Buffer.from(s, 'utf8')));
});

test('padding boundaries: every length 0..200 matches node:crypto', () => {
  const buf = nodeCrypto.randomBytes(200);
  for (let n = 0; n <= 200; n++) {
    const b = buf.subarray(0, n);
    assert.equal(md5Hex(b), ref('md5', b), 'md5 len ' + n);
    assert.equal(shaHex(b), ref('sha256', b), 'sha256 len ' + n);
  }
});

test('incremental updates with random chunk sizes give the same digest', () => {
  for (let round = 0; round < 20; round++) {
    const data = nodeCrypto.randomBytes(1 + Math.floor(Math.random() * 5000));
    const m = new H.MD5();
    const s = new H.SHA256();
    let off = 0;
    while (off < data.length) {
      const n = Math.floor(Math.random() * 130); // includes 0-length updates
      m.update(data.subarray(off, off + n));
      s.update(data.subarray(off, off + n));
      off += n;
    }
    assert.equal(H.toHex(m.digest()), ref('md5', data));
    assert.equal(H.toHex(s.digest()), ref('sha256', data));
  }
});

test('finalized hash cannot be reused', () => {
  const m = new H.MD5();
  m.digest();
  assert.throws(() => m.update('x'), /finalized/);
});

test('crypto.subtle fast path and portable SHA-256 agree', async () => {
  assert.equal(H.hasSubtle(), true); // Node provides globalThis.crypto.subtle
  const data = nodeCrypto.randomBytes(100000);
  assert.equal(H.toHex(await H.sha256Fast(data)), shaHex(data));
  const all = await H.digestAll('Grüße 世界 👋');
  assert.equal(H.toHex(all.sha256), ref('sha256', Buffer.from('Grüße 世界 👋')));
});

test('hashBlob: chunked file hashing, with and without crypto.subtle', async () => {
  const data = nodeCrypto.randomBytes(300001);
  const blob = new Blob([data]);
  const seen = [];
  const a = await H.hashBlob(blob, { chunkSize: 65537, onProgress: (f) => seen.push(f) });
  assert.equal(a.native, true);
  assert.equal(H.toHex(a.md5), ref('md5', data));
  assert.equal(H.toHex(a.sha256), ref('sha256', data));
  assert.equal(seen[seen.length - 1], 1);
  const b = await H.hashBlob(blob, { chunkSize: 4099, subtleLimit: 0 }); // force streaming path
  assert.equal(b.native, false);
  assert.equal(H.toHex(b.md5), ref('md5', data));
  assert.equal(H.toHex(b.sha256), ref('sha256', data));
  const empty = await H.hashBlob(new Blob([]), { subtleLimit: 0 });
  assert.equal(H.toHex(empty.md5), 'd41d8cd98f00b204e9800998ecf8427e');
});

test('formatting: hex, uppercase hex, Base64', () => {
  const d = H.md5('abc');
  assert.equal(H.format(d, 'hex'), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(H.format(d, 'hex', true), '900150983CD24FB0D6963F7D28E17F72');
  assert.equal(H.format(d, 'base64'), Buffer.from(d).toString('base64'));
  for (let n = 0; n < 10; n++) {
    const b = nodeCrypto.randomBytes(n);
    assert.equal(H.toBase64(b), b.toString('base64'));
  }
});

test('compare expected hash (hex any case, Base64, prefixes, whitespace)', () => {
  const ds = { MD5: H.md5('abc'), 'SHA-256': H.sha256('abc') };
  assert.equal(H.compare('900150983CD24FB0D6963F7D28E17F72', ds), 'MD5');
  assert.equal(H.compare('  sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad\n', ds), 'SHA-256');
  assert.equal(H.compare(Buffer.from(ds['SHA-256']).toString('base64'), ds), 'SHA-256');
  assert.equal(H.compare('900150983cd24fb0d6963f7d28e17f70', ds), null);
  assert.equal(H.compare('', ds), null);
});

test('large input (32 MB) matches node:crypto', () => {
  const data = new Uint8Array(32 * 1024 * 1024);
  for (let i = 0; i < data.length; i++) data[i] = i * 31 & 255;
  assert.equal(md5Hex(data), ref('md5', data));
  assert.equal(shaHex(data), ref('sha256', data));
});

test('hashPayload (worker / fallback entry): UTF-8 text, empty text and blobs with progress', async () => {
  const text = 'مرحبا 世界 👋';
  const r = await H.hashPayload({ text });
  assert.equal(r.bytes, Buffer.byteLength(text));
  assert.equal(H.toHex(r.md5), nodeCrypto.createHash('md5').update(text).digest('hex'));
  assert.equal(H.toHex(r.sha256), nodeCrypto.createHash('sha256').update(text).digest('hex'));
  const empty = await H.hashPayload({ text: '' });
  assert.equal(H.toHex(empty.md5), 'd41d8cd98f00b204e9800998ecf8427e');
  const data = nodeCrypto.randomBytes(300000);
  const seen = [];
  const b = await H.hashPayload({ blob: new Blob([data]) }, (p) => seen.push(p));
  assert.equal(H.toHex(b.sha256), nodeCrypto.createHash('sha256').update(data).digest('hex'));
  assert.equal(seen[seen.length - 1], 1);
});
