import { expect, fill, out, status, click, waitStatus } from '../../../tests/e2e/helpers.mjs';

// Regression: the JWT Decoder keeps all of its original behaviour after the migration.

const badge = (page, text) => page.waitForFunction((t) => document.getElementById('badge').textContent === t, text, { timeout: 5000 });
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

export default async function (page) {
  // The verification disclaimer is always visible.
  expect((await page.locator('.jwt-notice').textContent()).includes('Signature is NOT verified.'), true);

  // jwt.io example token (iat 1516239022 = 2018-01-18 01:30:22 UTC).
  await click(page, '#btnSample');
  await waitStatus(page, /^Decoded HS256 token/);
  expect(await out(page, '#headerEditor textarea'), '{\n  "alg": "HS256",\n  "typ": "JWT"\n}');
  expect(await out(page, '#payloadEditor textarea'), '{\n  "sub": "1234567890",\n  "name": "John Doe",\n  "iat": 1516239022\n}');
  expect(await page.locator('#signature').textContent(), 'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c');
  expect(await page.locator('#badge').textContent(), 'No expiry');
  const claims = await page.locator('#claims').textContent();
  expect(claims.includes('2018-01-18 01:30:22 UTC'), true);
  expect(claims.includes('years ago'), true);
  await click(page, '#btnCopyPayload');
  expect(JSON.parse(await page.evaluate(() => navigator.clipboard.readText())).name, 'John Doe');

  // Live decoding with expiry status and Unicode claims.
  const now = Math.floor(Date.now() / 1000);
  const active = b64u({ alg: 'RS256', typ: 'JWT', kid: 'k1' }) + '.' + b64u({ iss: 'https://issuer.example', sub: 'Jürgen 世界 👋', aud: ['a', 'b'], exp: now + 3 * 3600 + 120, iat: now }) + '.c2ln';
  await fill(page, '#inputEditor textarea', 'Bearer ' + active);
  await waitStatus(page, /^Decoded RS256 token/);
  expect(await page.locator('#badge').textContent(), 'Active');
  const c2 = await page.locator('#claims').textContent();
  expect(c2.includes('in 3 hours'), true);
  expect(c2.includes('Jürgen 世界 👋'), true);
  expect(c2.includes('a, b'), true);
  expect(c2.includes('k1'), true);

  const expired = b64u({ alg: 'HS256' }) + '.' + b64u({ exp: now - 2 * 86400 - 60 }) + '.c2ln';
  await fill(page, '#inputEditor textarea', expired);
  await badge(page, 'Expired');
  expect((await page.locator('#claims').textContent()).includes('2 days ago'), true);

  const notYet = b64u({ alg: 'HS256' }) + '.' + b64u({ nbf: now + 600, exp: now + 7200 }) + '.c2ln';
  await fill(page, '#inputEditor textarea', notYet);
  await badge(page, 'Not yet valid');

  // alg none warning.
  await fill(page, '#inputEditor textarea', b64u({ alg: 'none' }) + '.' + b64u({ sub: 'x' }) + '.');
  await waitStatus(page, /with 1 warning/);
  expect((await page.locator('#messages .notice.warn').textContent()).startsWith('alg is "none"'), true);

  // JWE: header only.
  await fill(page, '#inputEditor textarea', b64u({ alg: 'RSA-OAEP', enc: 'A256GCM' }) + '.a.b.c.d');
  await waitStatus(page, /JWE header/);
  expect(await page.locator('#badge').textContent(), 'Encrypted');
  expect((await out(page, '#headerEditor textarea')).includes('"enc": "A256GCM"'), true);

  // Errors.
  await fill(page, '#inputEditor textarea', 'abc.def');
  await waitStatus(page, /^Cannot decode/);
  expect(await status(page), 'Cannot decode: A JWT has 3 segments separated by dots (header.payload.signature), or 5 for an encrypted JWE; this input has 2 segments');
  await fill(page, '#inputEditor textarea', 'eyJ+bGciOiJIUzI1NiJ9.e30.x');
  await waitStatus(page, /base64url/);
  expect((await status(page)).startsWith("Cannot decode: Invalid base64url in the header at position 4: '+'"), true);
  await fill(page, '#inputEditor textarea', b64u({ alg: 'HS256' }) + '.' + Buffer.from('{"a":').toString('base64url') + '.x');
  await waitStatus(page, /not valid JSON/);
  expect((await status(page)).startsWith('Cannot decode: The payload is not valid JSON'), true);
  expect(await out(page, '#headerEditor textarea'), '{\n  "alg": "HS256"\n}');
  expect(await out(page, '#payloadEditor textarea'), '{"a":');

  // Empty input.
  await click(page, '#btnClear');
  expect(await out(page, '#headerEditor textarea'), '');
  await page.locator('#inputEditor textarea').press('Control+Enter');
  expect(await status(page), 'Input is empty. Paste a JWT first.');

  // Header / payload downloads; Ctrl+Enter decodes immediately.
  await fill(page, '#inputEditor textarea', b64u({ alg: 'HS256' }) + '.' + b64u({ name: 'مرحبا' }) + '.c2ln');
  await page.locator('#inputEditor textarea').press('Control+Enter');
  expect(await status(page), 'Decoded HS256 token — signature not verified');
  expect((await out(page, '#payloadEditor textarea')).includes('مرحبا'), true);
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '#btnDownloadPayload')]);
  expect(dl.suggestedFilename(), 'jwt-payload.json');
  await click(page, '#btnCopySig');
  await waitStatus(page, /^Signature copied/);
  expect(await page.evaluate(() => navigator.clipboard.readText()), 'c2ln');

  // Nothing about the token is persisted.
  const stored = await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage));
  expect(stored.includes('c2ln') || stored.includes('eyJ'), false);
}
