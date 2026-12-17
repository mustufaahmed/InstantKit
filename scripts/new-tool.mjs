/**
 * Tool scaffold:  npm run new-tool -- --id word-counter --name "Word Counter" --category text --template io
 * Creates src/tools/<id>/ with tool.js, core.js, core.test.js and e2e.mjs stubs that work
 * out of the box, then prints the registry entry to add to src/registry/tools.js
 * (with enabled: false until the tool is finished). See TOOL_DEVELOPMENT_GUIDE.md.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { values: a } = parseArgs({ options: {
  id: { type: 'string' }, name: { type: 'string' }, category: { type: 'string', default: 'utilities' },
  template: { type: 'string', default: 'io' }, icon: { type: 'string', default: 'wrench' },
  description: { type: 'string' }, force: { type: 'boolean', default: false },
} });

const { CATEGORIES } = await import(pathToFileURL(join(root, 'src/config/categories.js')).href);
const { TEMPLATES } = await import(pathToFileURL(join(root, 'src/registry/templates.js')).href);
const { TOOLS } = await import(pathToFileURL(join(root, 'src/registry/tools.js')).href);

function fail(msg) { console.error('new-tool: ' + msg); process.exit(1); }
if (!a.id || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(a.id)) fail('--id is required (kebab-case, e.g. word-counter)');
if (!a.name) fail('--name is required');
if (!CATEGORIES.some((c) => c.id === a.category)) fail('unknown --category; one of: ' + CATEGORIES.map((c) => c.id).join(', '));
if (!['io', 'generator', 'calculator'].includes(a.template)) fail('the scaffold supports --template io | generator | calculator (see the guide for compare / file / visual)');
if (TOOLS.some((t) => t.id === a.id || t.slug === a.id)) fail('a tool with id/slug "' + a.id + '" already exists');
const dir = join(root, 'src', 'tools', a.id);
if (existsSync(dir) && !a.force) fail(dir + ' already exists (use --force to overwrite)');

const tpl = TEMPLATES[a.template];
const q = (s) => JSON.stringify(s);
const files = {};

files['core.js'] = `// @ts-check
/** ${a.name} — processing logic. Pure functions, no DOM (runs in Node, workers and the page). */

/**
 * @param {string} text
 * @returns {string}
 */
export function process(text) {
  if (!text.trim()) throw new Error('Input is empty. Type or paste some text first.');
  return text.trim();
}
`;

files['core.test.js'] = `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { process } from './core.js';

test('processes text', () => {
  assert.equal(process('  hello  '), 'hello');
});

test('keeps Unicode intact', () => {
  assert.equal(process('مرحبا 世界 👋'), 'مرحبا 世界 👋');
});

test('rejects empty input with a helpful message', () => {
  assert.throws(() => process('   '), /Input is empty/);
});
`;

if (a.template === 'io') {
  files['tool.js'] = `// @ts-check
/** ${a.name} — UI. Logic lives in ./core.js. */
import { createIoWorkspace, standardActions } from '../../templates/io.js';
import { process } from './core.js';

/** @type {import('../../registry/types.js').ToolModule} */
export default {
  mount(ctx) {
    /** @type {ReturnType<typeof createIoWorkspace>} */
    let ws;
    const std = standardActions(ctx, () => ws);
    ws = createIoWorkspace(ctx, {
      input: { title: 'Input', label: 'Input', placeholder: 'Type or paste text\\u2026', accept: '.txt,text/plain' },
      output: { title: 'Output', label: 'Output', download: () => ({ filename: ${q(a.id + '.txt')}, mime: 'text/plain' }) },
      toolbar: [
        { label: 'Input', items: [std.paste(), std.upload('.txt,text/plain')] },
        { label: 'Actions', items: [
          { type: 'button', id: 'btnRun', label: 'Run', icon: 'play', variant: 'primary', title: 'Run (Ctrl/\\u2318+Enter)', onClick: run },
        ] },
        { label: 'Reset', items: [std.clear()] },
      ],
    });

    function run() {
      const input = /** @type {import('../../ui/editor.js').Editor} */ (ws.input);
      try {
        ws.output.set(process(input.value), null);
        ctx.status('ok', 'Done');
      } catch (e) {
        ctx.status('error', /** @type {Error} */ (e).message);
      }
    }
    ctx.onPrimaryShortcut(run);
  },
};
`;
  files['e2e.mjs'] = `import { expect, fill, click, out, status } from '../../../tests/e2e/helpers.mjs';

export default async function (page) {
  await click(page, '#btnRun');
  expect(await status(page), 'Input is empty. Type or paste some text first.');
  await fill(page, '#inputEditor textarea', '  hello  ');
  await click(page, '#btnRun');
  expect(await out(page), 'hello');
}
`;
} else {
  const isCalc = a.template === 'calculator';
  files['tool.js'] = `// @ts-check
/** ${a.name} — UI. Logic lives in ./core.js. */
import { ${isCalc ? 'createCalculatorWorkspace' : 'createGeneratorWorkspace'} } from '../../templates/${a.template}.js';
import { h } from '../../ui/dom.js';
import { field } from '../../ui/components.js';
import { process } from './core.js';

/** @type {import('../../registry/types.js').ToolModule} */
export default {
  mount(ctx) {
    const input = /** @type {HTMLInputElement} */ (h('input', { class: 'input', id: 'value', type: 'text', value: 'hello' }));
    const result = h('output', { id: 'resultValue', for: 'value' });
    ${isCalc
      ? `createCalculatorWorkspace(ctx, { form: { title: 'Input', content: [field({ label: 'Value', for: 'value' }, input)] }, result: { title: 'Result', content: [result] } });`
      : `createGeneratorWorkspace(ctx, { settings: { title: 'Options', content: [field({ label: 'Value', for: 'value' }, input)] }, result: { title: 'Result', content: [result] } });`}
    function update() {
      try { result.textContent = process(input.value); ctx.status('', 'Ready'); }
      catch (e) { result.textContent = ''; ctx.status('error', /** @type {Error} */ (e).message); }
    }
    input.addEventListener('input', update, { signal: ctx.signal });
    ctx.onPrimaryShortcut(update);
    update();
  },
};
`;
  files['e2e.mjs'] = `import { expect, fill } from '../../../tests/e2e/helpers.mjs';

export default async function (page) {
  await fill(page, '#value', '  hi  ');
  expect(await page.locator('#resultValue').textContent(), 'hi');
}
`;
}

mkdirSync(dir, { recursive: true });
for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);

const layouts = tpl.layouts;
console.log(`Created src/tools/${a.id}/ (${Object.keys(files).join(', ')}).

Add this entry to src/registry/tools.js (keep enabled: false until it is finished and tested):

  {
    id: ${q(a.id)}, name: ${q(a.name)}, slug: ${q(a.id)}, category: ${q(a.category)}, icon: ${q(a.icon)}, order: 100,
    description: ${q(a.description || 'TODO: one short sentence.')},
    keywords: [], aliases: [],
    template: ${q(a.template)}, layouts: ${JSON.stringify(layouts).replace(/,/g, ', ')}, defaultLayout: ${q(layouts[0])},
    capabilities: {}, legacyPaths: [], enabled: false,
    load: () => import('../tools/${a.id}/tool.js'),
  },

Then: npm run routes && npm run validate && npm test && node tests/e2e/run.mjs ${a.id}`);
