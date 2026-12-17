import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoutes } from './router.js';
import { createRegistry } from '../registry/index.js';
import { TOOLS } from '../registry/tools.js';
import { CATEGORIES } from '../config/categories.js';

const reg = createRegistry(TOOLS, CATEGORIES);
const base = new URL('https://example.test/tools/');
const routes = createRoutes(reg, base);
const parse = (p) => routes.parse(new URL(p, base));

test('home, with category and query', () => {
  assert.deepEqual(parse('./'), { kind: 'home', category: '', query: '' });
  assert.deepEqual(parse('index.html?category=developer&q=json'), { kind: 'home', category: 'developer', query: 'json' });
  assert.equal(parse('./?category=bogus').category, '');
});

test('tool routes resolve from the registry', () => {
  const r = parse('json-formatter.html');
  assert.equal(r.kind, 'tool');
  assert.equal(r.entry.id, 'json-formatter');
});

test('aliases resolve and canonicalise; tools.html keeps its query', () => {
  assert.equal(parse('tools.html').kind, 'home');
  assert.equal(routes.canonical(new URL('tools.html?q=x', base)), 'https://example.test/tools/?q=x');
  assert.equal(routes.canonical(new URL('json-formatter.html', base)), null);
});

test('unknown, nested and foreign URLs are not found', () => {
  assert.equal(parse('nope.html').kind, 'notfound');
  assert.equal(parse('sub/json-formatter.html').kind, 'notfound');
  assert.equal(routes.parse(new URL('https://other.test/tools/json-formatter.html')).kind, 'notfound');
  assert.equal(parse('../json-formatter.html').kind, 'notfound');
});

test('hrefs', () => {
  assert.equal(routes.toolHref(reg.byId.get('base64')), 'base64.html');
  assert.equal(routes.homeHref(), './');
  assert.equal(routes.homeHref({ category: 'text', q: 'a b' }), './?category=text&q=a+b');
});
