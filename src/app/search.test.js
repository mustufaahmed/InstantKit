import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, createSearchIndex } from './search.js';
import { createRegistry } from '../registry/index.js';
import { TOOLS } from '../registry/tools.js';
import { CATEGORIES } from '../config/categories.js';
import { simulateTools } from '../../tests/scale/simulate.mjs';

const reg = createRegistry(TOOLS, CATEGORIES);
const idx = createSearchIndex(reg.tools, reg.categoryById);
const ids = (q, o) => idx.search(q, o).map((t) => t.id);

test('normalize: case, accents, Arabic variants, separators', () => {
  assert.equal(normalize('  Café-Crème_JSON '), 'cafe creme json');
  assert.equal(normalize('أداة'), normalize('اداة'));
  assert.equal(normalize('مُنَسِّق'), 'منسق');
});

test('finds by name, prefix, alias, keyword, category and description', () => {
  assert.equal(ids('json formatter')[0], 'json-formatter');
  assert.equal(ids('jso')[0], 'json-formatter');
  assert.ok(ids('json beautifier').includes('json-formatter'), 'alias');
  assert.ok(ids('sha256').includes('hash-generator'), 'keyword');
  assert.ok(ids('epoch').includes('timestamp-converter'));
  assert.ok(ids('JWT')[0] === 'jwt-decoder');
});

test('every query word must match; no match gives an empty list', () => {
  assert.deepEqual(ids('json qwertyuiop'), []);
  assert.deepEqual(ids('zzzzzz'), []);
});

test('empty query lists everything; category filter and limit apply', () => {
  assert.equal(ids('').length, reg.tools.length);
  assert.ok(ids('', { category: 'developer' }).every((id) => reg.byId.get(id).category === 'developer'));
  assert.equal(ids('', { limit: 3 }).length, 3);
});

test('search stays under 20 ms per query with 1,000 tools', () => {
  const sim = createRegistry(simulateTools(1000), CATEGORIES);
  const big = createSearchIndex(sim.tools, sim.categoryById);
  const queries = ['json', 'conv', 'image color', 'calculator tax', 'zzz', 'v', 'markdown viewer 3', 'qr generator online'];
  for (const q of queries) big.search(q); // warm-up (JIT); the browser index is built at startup
  // CPU time of this process, not wall-clock: node --test runs test files in parallel processes,
  // so wall-clock samples include other files' work. (Per-keystroke timing in a real browser is
  // measured by tests/scale and tests/perf.)
  const rounds = 5;
  const cpu0 = process.cpuUsage();
  for (let r = 0; r < rounds; r++) for (const q of queries) big.search(q);
  const cpu = process.cpuUsage(cpu0);
  const perQueryMs = (cpu.user + cpu.system) / 1000 / (rounds * queries.length);
  assert.ok(perQueryMs < 20, 'average CPU time per query ' + perQueryMs.toFixed(2) + ' ms');
  assert.ok(big.search('json formatter').length > 0);
});
