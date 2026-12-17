/**
 * Simulated registries for scalability tests (100 / 250 / 500 / 1000 tools).
 * Test-only: never imported by the app, never built, never deployed.
 * Simulated tools load tests/scale/stub-tool.js, a trivial module that mounts an io workspace.
 */
import { CATEGORIES } from '../../src/config/categories.js';

const WORDS = ['json', 'xml', 'csv', 'image', 'color', 'text', 'number', 'date', 'pdf', 'hash', 'base', 'unit', 'tax', 'vat', 'loan', 'qr', 'case', 'slug', 'token', 'markdown', 'html', 'svg', 'audio', 'zip'];
const VERBS = ['Formatter', 'Converter', 'Validator', 'Generator', 'Calculator', 'Viewer', 'Encoder', 'Decoder', 'Counter', 'Checker', 'Compressor', 'Splitter'];
const ICONS = ['braces', 'file-code', 'hash', 'calculator', 'image', 'type', 'binary', 'key-round', 'clock', 'wrench'];
const TEMPLATES = [['io', ['vertical', 'horizontal'], 'vertical'], ['generator', ['default'], 'default'], ['calculator', ['default'], 'default'], ['compare', ['horizontal'], 'horizontal']];

/**
 * @param {number} n
 * @param {(id: string) => () => Promise<any>} [loader]
 */
export function simulateTools(n, loader = () => () => import('./stub-tool.js')) {
  const tools = [];
  for (let i = 0; i < n; i++) {
    const w = WORDS[i % WORDS.length];
    const v = VERBS[Math.floor(i / WORDS.length) % VERBS.length];
    const k = Math.floor(i / (WORDS.length * VERBS.length));
    const name = w.toUpperCase().slice(0, 1) + w.slice(1) + ' ' + v + (k ? ' ' + (k + 1) : '');
    const id = 'sim-' + String(i).padStart(4, '0') + '-' + w + '-' + v.toLowerCase();
    const [template, layouts, defaultLayout] = TEMPLATES[i % TEMPLATES.length];
    tools.push({
      id, name, slug: id, category: CATEGORIES[i % CATEGORIES.length].id, icon: ICONS[i % ICONS.length], order: i,
      description: 'Simulated ' + v.toLowerCase() + ' for ' + w + ' data, number ' + i + '.',
      keywords: [w, v.toLowerCase(), 'simulated'], aliases: [w + ' ' + v.toLowerCase() + ' online'],
      template, layouts, defaultLayout, capabilities: {}, legacyPaths: [], enabled: true,
      load: loader(id),
    });
  }
  return tools;
}
