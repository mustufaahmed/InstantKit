import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPrefs, defaults, sanitize, PREFS_KEY, MAX_RECENT } from './prefs.js';

function memoryStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}

test('defaults when storage is empty', () => {
  assert.deepEqual(createPrefs(memoryStorage()).value, defaults());
});

test('corrupted JSON, wrong types and hostile values fall back safely', () => {
  for (const bad of ['{', 'null', '[]', '"x"', '42', JSON.stringify({ theme: 'neon', toolbar: 7, editor: { fontSize: 99, wrap: 'yes' }, panels: { 'a:b': 2, '<x>': 0.5 }, favorites: 'json', recent: [1, '../../etc'], toolLayouts: { 'json-formatter': '<img onerror>' } })]) {
    const p = createPrefs(memoryStorage({ [PREFS_KEY]: bad })).value;
    assert.deepEqual(p, defaults(), bad);
  }
});

test('valid values survive a round trip', () => {
  const s = memoryStorage();
  const a = createPrefs(s);
  a.update('theme', (p) => { p.theme = 'dark'; });
  a.update('toolbar', (p) => { p.toolbar = 'horizontal'; });
  a.update('editor', (p) => { p.editor.fontSize = 16; p.editor.wrap = false; });
  a.update('panels', (p) => { p.panels['json-formatter:io'] = 0.6; });
  a.toggleFavorite('json-formatter');
  a.touchRecent('base64');
  const b = createPrefs(s).value;
  assert.equal(b.theme, 'dark');
  assert.equal(b.toolbar, 'horizontal');
  assert.equal(b.editor.fontSize, 16);
  assert.equal(b.editor.wrap, false);
  assert.equal(b.panels['json-formatter:io'], 0.6);
  assert.deepEqual(b.favorites, ['json-formatter']);
  assert.deepEqual(b.recent, ['base64']);
});

test('only preference keys are stored: no tool content', () => {
  const s = memoryStorage();
  const a = createPrefs(s);
  a.update('theme', (p) => { /** @type {any} */ (p).input = 'secret token'; p.theme = 'light'; });
  const stored = JSON.parse(s.getItem(PREFS_KEY));
  assert.deepEqual(Object.keys(stored).sort(), Object.keys(defaults()).sort());
  assert.ok(!JSON.stringify(stored).includes('secret'));
});

test('individual and full reset', () => {
  const a = createPrefs(memoryStorage());
  a.update('theme', (p) => { p.theme = 'dark'; });
  a.toggleFavorite('base64');
  a.reset('theme');
  assert.equal(a.value.theme, 'system');
  assert.deepEqual(a.value.favorites, ['base64']);
  a.resetAll();
  assert.deepEqual(a.value, defaults());
});

test('favorites toggle; recents are de-duplicated, newest first and capped', () => {
  const a = createPrefs(memoryStorage());
  assert.equal(a.toggleFavorite('x'), true);
  assert.equal(a.isFavorite('x'), true);
  assert.equal(a.toggleFavorite('x'), false);
  for (let i = 0; i < 20; i++) a.touchRecent('t' + (i % 10));
  assert.equal(a.value.recent.length, MAX_RECENT);
  assert.equal(a.value.recent[0], 't9');
  assert.equal(new Set(a.value.recent).size, a.value.recent.length);
});

test('legacy theme key from the original JSON Formatter is honoured once', () => {
  assert.equal(createPrefs(memoryStorage({ 'jf-theme': 'dark' })).value.theme, 'dark');
  assert.equal(createPrefs(memoryStorage({ 'jf-theme': 'dark', [PREFS_KEY]: JSON.stringify({ theme: 'light' }) })).value.theme, 'light');
});

test('storage that throws keeps preferences in memory for the visit', () => {
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() {} };
  const a = createPrefs(throwing);
  assert.equal(a.persistent, false);
  a.update('theme', (p) => { p.theme = 'dark'; });
  assert.equal(a.value.theme, 'dark');
  const quota = memoryStorage();
  quota.setItem = () => { throw new Error('QuotaExceeded'); };
  const b = createPrefs(quota);
  b.update('theme', (p) => { p.theme = 'dark'; });
  assert.equal(b.value.theme, 'dark');
  assert.equal(b.persistent, false);
});

test('no storage at all', () => {
  const a = createPrefs(null);
  a.toggleFavorite('base64');
  assert.deepEqual(a.value.favorites, ['base64']);
});

test('sanitize is idempotent', () => {
  const p = sanitize({ theme: 'dark', favorites: ['a', 'a', 'b'] });
  assert.deepEqual(sanitize(p), p);
  assert.deepEqual(p.favorites, ['a', 'b']);
});
