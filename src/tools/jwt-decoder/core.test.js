import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as J from './core.js';


// Example token from https://jwt.io (HS256, secret "your-256-bit-secret").
const JWT_IO = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
const b64u = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');

test('decodes the jwt.io example', () => {
  const r = J.decode(JWT_IO);
  assert.equal(r.kind, 'JWS');
  assert.deepEqual(r.header, { alg: 'HS256', typ: 'JWT' });
  assert.deepEqual(r.payload, { sub: '1234567890', name: 'John Doe', iat: 1516239022 });
  assert.equal(r.signature, 'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c');
  assert.deepEqual(r.warnings, []);
  // 1516239022 = 2018-01-18T01:30:22Z
  const iat = J.timeClaims(r.payload)[0];
  assert.equal(iat.key, 'iat');
  assert.equal(J.utcString(iat.ms), '2018-01-18 01:30:22 UTC');
});

test('accepts Bearer prefix, quotes and whitespace', () => {
  assert.equal(J.decode('  Bearer ' + JWT_IO + '\n').payload.name, 'John Doe');
  assert.equal(J.decode('Authorization: Bearer ' + JWT_IO).payload.name, 'John Doe');
  assert.equal(J.decode('"' + JWT_IO + '"').payload.name, 'John Doe');
});

test('decodes UTF-8 claims', () => {
  const t = b64u({ alg: 'HS256' }) + '.' + b64u({ name: 'Grüße 世界 👋' }) + '.sig';
  assert.equal(J.decode(t).payload.name, 'Grüße 世界 👋');
});

test('reports structural errors', () => {
  assert.throws(() => J.decode(''), /empty/);
  assert.throws(() => J.decode('abc'), /3 segments.*1 segment \(no dots\)/);
  assert.throws(() => J.decode('a.b'), /this input has 2 segments/);
  assert.throws(() => J.decode('a.b.c.d'), /4 segments/);
});

test('reports invalid base64url with position', () => {
  assert.throws(() => J.decode('eyJ+bGciOiJIUzI1NiJ9.e30.x'), (e) => /header at position 4: '\+' \(standard Base64/.test(e.message) && e.pos === 3);
  assert.throws(() => J.decode('eyJhbGciOiJIUzI1NiJ9.e30=.x'), /payload at position 25: '='/);
  assert.throws(() => J.decode('eyJhbGciOiJIUzI1NiJ9.e.x'), /length 1 is impossible/);
  assert.throws(() => J.decode('eyJhbGciOiJIUzI1NiJ9.e30.a*b'), /signature at position 27/);
});

test('reports invalid JSON and keeps the decoded header', () => {
  const t = b64u({ alg: 'HS256' }) + '.' + b64u('{"a":') + '.x';
  assert.throws(() => J.decode(t), (e) => /payload is not valid JSON/.test(e.message) && e.partial.header.alg === 'HS256');
  assert.throws(() => J.decode(b64u('[1]') + '.' + b64u({}) + '.x'), /header must be a JSON object, found an array/);
  assert.throws(() => J.decode(b64u({ alg: 'x' }) + '.' + Buffer.from([0xff, 0xfe]).toString('base64url') + '.x'), /not valid UTF-8/);
});

test('JWE: decodes only the protected header', () => {
  const t = b64u({ alg: 'RSA-OAEP', enc: 'A256GCM' }) + '.key.iv.cipher.tag';
  const r = J.decode(t);
  assert.equal(r.kind, 'JWE');
  assert.equal(r.header.enc, 'A256GCM');
  assert.equal(r.payload, null);
  assert.match(r.warnings[0], /encrypted/);
});

test('warns about alg none', () => {
  const r = J.decode(b64u({ alg: 'none' }) + '.' + b64u({ sub: 'x' }) + '.');
  assert.equal(r.signature, '');
  assert.match(r.warnings[0], /alg is "none"/);
});

test('time claims and status', () => {
  const now = Date.UTC(2024, 0, 1, 12, 0, 0);
  const s = now / 1000;
  assert.equal(J.status({ exp: s - 1 }, now).state, 'expired');
  assert.equal(J.status({ exp: s }, now).state, 'expired');
  assert.equal(J.status({ exp: s + 3600 }, now).state, 'active');
  assert.equal(J.status({ nbf: s + 60, exp: s + 3600 }, now).state, 'notyet');
  assert.equal(J.status({}, now).state, 'noexp');
  assert.equal(J.status({ exp: 'soon' }, now).state, 'noexp');
  const rows = J.timeClaims({ exp: 'x', nbf: 1e12, iat: 1.5 });
  assert.equal(rows.length, 3);
  assert.match(rows[0].error, /Not a NumericDate/);
  assert.match(rows[1].note, /milliseconds/);
  assert.equal(rows[2].ms, 1500);
  assert.equal(J.utcString(1500), '1970-01-01 00:00:01.500 UTC');
});

test('relative time', () => {
  const now = 1e12;
  assert.equal(J.relative(now + 3 * 3600000 + 59 * 60000, now), 'in 3 hours');
  assert.equal(J.relative(now - 2 * 86400000, now), '2 days ago');
  assert.equal(J.relative(now - 1000, now), '1 second ago');
  assert.equal(J.relative(now, now), 'just now');
  assert.equal(J.relative(now + 400 * 86400000, now), 'in 1 year');
});

test('large payload', () => {
  const big = { data: 'x€'.repeat(100000) };
  assert.equal(J.decode(b64u({ alg: 'HS256' }) + '.' + b64u(big) + '.s').payload.data.length, 200000);
});

test('decodes Arabic claims', () => {
  const t = b64u({ alg: 'HS256' }) + '.' + b64u({ name: 'مرحبا' }) + '.sig';
  assert.equal(J.decode(t).payload.name, 'مرحبا');
});

test('JwtError carries the position and partial result', () => {
  assert.throws(() => J.decode('eyJ+bGciOiJIUzI1NiJ9.e30.x'), (e) => e instanceof J.JwtError && e.pos === 3);
  assert.equal(J.clean('  "Bearer abc"  '), 'Bearer abc');
});
