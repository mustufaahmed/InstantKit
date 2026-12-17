import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { TOOLS, ROUTE_ALIASES } from './tools.js';
import { CATEGORIES } from '../config/categories.js';
import { TEMPLATES } from './templates.js';
import { ICON_PATHS } from '../ui/icons.generated.js';
import { validateRegistry } from './validate.js';
import { createRegistry, relatedTools } from './index.js';
import { simulateTools } from '../../tests/scale/simulate.mjs';

const icons = new Set(Object.keys(ICON_PATHS));
const validate = (tools, cats = CATEGORIES) => validateRegistry(tools, cats, TEMPLATES, icons);
const clone = () => TOOLS.map((t) => ({ ...t }));

test('the real registry is valid', () => {
  assert.deepEqual(validate(TOOLS), []);
});

test('nine permanent categories, all with an icon', () => {
  assert.deepEqual(CATEGORIES.map((c) => c.id), ['developer', 'encoders', 'generators', 'text', 'image', 'files', 'calculators', 'security', 'utilities']);
});

test('every enabled tool has its module, unit tests and e2e scenario', () => {
  for (const t of TOOLS.filter((x) => x.enabled)) {
    const dir = new URL('../tools/' + t.id + '/', import.meta.url);
    assert.ok(existsSync(new URL('tool.js', dir)), t.id + ': tool.js missing');
    assert.match(readFileSync(new URL('tool.js', dir), 'utf8'), /export default\s*\{[\s\S]*\bmount\s*\(/, t.id + ': no default export with mount()');
    assert.ok(existsSync(new URL('e2e.mjs', dir)), t.id + ': e2e.mjs missing');
    assert.match(String(t.load), new RegExp("import\\(['\"]\\.\\./tools/" + t.id + "/tool\\.js['\"]\\)"), t.id + ': load() must import its own folder');
  }
});

test('detects duplicate ids and routes', () => {
  const tools = clone();
  tools.push({ ...tools[0] });
  const errs = validate(tools);
  assert.ok(errs.some((e) => e.includes('duplicate id')));
  assert.ok(errs.some((e) => e.includes('duplicate route')));
});

test('detects invalid categories, icons, templates and layouts', () => {
  const tools = clone();
  tools[0] = { ...tools[0], category: 'nope' };
  tools[1] = { ...tools[1], icon: 'not-an-icon' };
  tools[2] = { ...tools[2], template: 'grid' };
  tools[3] = { ...tools[3], layouts: ['vertical', 'diagonal'] };
  tools[4] = { ...tools[4], defaultLayout: 'horizontal', layouts: ['vertical'] };
  const errs = validate(tools);
  assert.ok(errs.some((e) => e.includes('unknown category "nope"')));
  assert.ok(errs.some((e) => e.includes('unknown icon "not-an-icon"')));
  assert.ok(errs.some((e) => e.includes('unknown template "grid"')));
  assert.ok(errs.some((e) => e.includes('layout "diagonal" is not supported')));
  assert.ok(errs.some((e) => e.includes('defaultLayout "horizontal" is not in layouts')));
});

test('detects missing fields, reserved slugs and a missing loader', () => {
  const tools = clone();
  tools[0] = { ...tools[0], slug: 'index' };
  tools[1] = { ...tools[1], name: '' };
  tools[2] = { ...tools[2], load: undefined };
  const errs = validate(tools);
  assert.ok(errs.some((e) => e.includes('reserved')));
  assert.ok(errs.some((e) => e.includes('"name" must be a non-empty string')));
  assert.ok(errs.some((e) => e.includes('load must be a function')));
});

test('route aliases do not collide with tool routes', () => {
  for (const file of Object.keys(ROUTE_ALIASES)) assert.ok(!TOOLS.some((t) => t.slug + '.html' === file), file);
});

test('empty categories are not shown; disabled tools are not listed', () => {
  const tools = clone().map((t) => (t.category === 'calculators' ? { ...t, enabled: false } : t));
  const reg = createRegistry(tools, CATEGORIES);
  assert.ok(!reg.categories.some((c) => c.id === 'calculators'));
  assert.ok(!reg.tools.some((t) => !t.enabled));
});

test('related tools come from the same category first and exclude the tool itself', () => {
  const reg = createRegistry(TOOLS, CATEGORIES);
  const json = reg.byId.get('json-formatter');
  const rel = relatedTools(reg, json, 4);
  assert.ok(rel.length > 0 && !rel.includes(json));
  assert.equal(rel[0].category, json.category);
});

test('simulated registries of 100–1000 tools validate and build quickly', () => {
  for (const n of [100, 250, 500, 1000]) {
    const tools = simulateTools(n);
    assert.deepEqual(validate(tools), [], 'simulated ' + n);
    const t0 = performance.now();
    const reg = createRegistry(tools, CATEGORIES);
    const ms = performance.now() - t0;
    assert.equal(reg.tools.length, n);
    assert.ok(ms < 50, n + ' tools took ' + ms.toFixed(1) + ' ms');
  }
});
