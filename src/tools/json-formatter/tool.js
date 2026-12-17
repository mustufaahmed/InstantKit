// @ts-check
/**
 * JSON Formatter — UI. Processing lives in ./core.js (unchanged from the original page).
 * All original actions are kept: Paste, Upload (+ drag-and-drop), Validate, Beautify,
 * Minify, Indentation, Convert to CSV / XML / YAML, Clear, Copy, Download, Ctrl/Cmd+Enter.
 */
import { parse, format, toCSV, toXML, toYAML, JsonError } from './core.js';
import { createIoWorkspace, standardActions } from '../../templates/io.js';
import { highlightJSON } from '../../ui/highlight.js';

const OUTPUT_TYPES = {
  beautify: { title: 'JSON Output', file: 'formatted.json', mime: 'application/json' },
  minify: { title: 'JSON Output', file: 'minified.json', mime: 'application/json' },
  csv: { title: 'CSV Output', file: 'data.csv', mime: 'text/csv' },
  xml: { title: 'XML Output', file: 'data.xml', mime: 'application/xml' },
  yaml: { title: 'YAML Output', file: 'data.yaml', mime: 'application/yaml' },
};

/** @param {any} root */
function describeRoot(root) {
  if (root.type === 'object') return 'object with ' + root.entries.length + ' ' + (root.entries.length === 1 ? 'key' : 'keys');
  if (root.type === 'array') return 'array with ' + root.items.length + ' ' + (root.items.length === 1 ? 'item' : 'items');
  return root.type;
}

/** @type {import('../../registry/types.js').ToolModule} */
export default {
  mount(ctx) {
    /** @type {keyof typeof OUTPUT_TYPES | null} */
    let lastAction = null;
    /** @type {ReturnType<typeof createIoWorkspace>} */
    let ws;
    const std = standardActions(ctx, () => ws);

    ws = createIoWorkspace(ctx, {
      input: {
        title: 'JSON Input',
        label: 'JSON input',
        placeholder: 'Paste JSON here, upload a file, or drop a .json file\u2026\n\n{"name":"Hotel","price":4500.00,"active":true}',
        accept: '.json,application/json,text/plain',
        onFile: () => run('validate'),
      },
      output: {
        title: 'JSON Output',
        label: 'Output',
        download: () => {
          const t = OUTPUT_TYPES[lastAction || 'beautify'];
          // CSV gets a BOM so spreadsheet apps detect UTF-8.
          return { filename: t.file, mime: t.mime, data: lastAction === 'csv' && ws.output.text ? '\uFEFF' + ws.output.text : undefined };
        },
      },
      toolbar: [
        { label: 'Input', items: [std.paste((text) => run('validate')), std.upload('.json,application/json,text/plain')] },
        { label: 'Format', items: [
          { type: 'button', id: 'btnValidate', label: 'Validate', icon: 'check', onClick: () => run('validate') },
          { type: 'button', id: 'btnBeautify', label: 'Beautify', icon: 'braces', variant: 'primary', title: 'Beautify (Ctrl/\u2318+Enter)', onClick: () => run('beautify') },
          { type: 'button', id: 'btnMinify', label: 'Minify', icon: 'minimize-2', onClick: () => run('minify') },
          { type: 'select', id: 'indent', label: 'Indentation', value: '4', options: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: '8', label: '8 spaces' }],
            onChange: () => { if (ws.output.text && (lastAction === 'beautify' || lastAction === 'xml' || lastAction === 'yaml')) run(lastAction); } },
        ] },
        { label: 'Convert', items: [
          { type: 'select', id: 'convertTo', label: 'Convert to', value: 'csv', options: [{ value: 'csv', label: 'CSV' }, { value: 'xml', label: 'XML' }, { value: 'yaml', label: 'YAML' }] },
          { type: 'button', id: 'btnConvert', label: 'Convert', icon: 'arrow-right-left', onClick: () => run(/** @type {any} */ (ws.toolbar.get('convertTo').value)) },
        ] },
        { label: 'Reset', items: [std.clear(() => { lastAction = null; ws.output.setTitle('JSON Output'); })] },
      ],
    });
    const input = /** @type {import('../../ui/editor.js').Editor} */ (ws.input);

    const indentStr = () => ' '.repeat(Number(ws.toolbar.get('indent').value));

    /** Parse the input; on failure show the error and return null. */
    function parseInput() {
      const text = input.value;
      if (!text.trim()) {
        ctx.status('error', 'Input is empty. Paste or upload some JSON first.');
        return null;
      }
      const t0 = performance.now();
      try {
        const root = parse(text);
        input.clearError();
        return { root, ms: performance.now() - t0 };
      } catch (e) {
        if (e instanceof JsonError) {
          ctx.status('error', 'Invalid JSON: ' + e.message + ' (line ' + e.line + ', column ' + e.col + ')');
          input.markError(e.line, e.pos);
        } else if (e instanceof RangeError) {
          ctx.status('error', 'Invalid JSON: nesting is too deep to process');
        } else {
          throw e;
        }
        return null;
      }
    }

    /** @param {'validate' | keyof typeof OUTPUT_TYPES} action */
    function run(action) {
      const parsed = parseInput();
      if (!parsed) return;
      const { root, ms } = parsed;
      const what = 'Valid JSON (' + describeRoot(root) + ')';
      if (action === 'validate') {
        ctx.status('ok', what + ' \u00b7 checked in ' + ms.toFixed(1) + ' ms');
        return;
      }
      const t0 = performance.now();
      let text = '';
      if (action === 'beautify') text = format(root, indentStr());
      else if (action === 'minify') text = format(root, '');
      else if (action === 'csv') text = toCSV(root);
      else if (action === 'xml') text = toXML(root, indentStr());
      else if (action === 'yaml') text = toYAML(root, indentStr());
      lastAction = action;
      ws.output.setTitle(OUTPUT_TYPES[action].title);
      ws.output.set(text, action === 'beautify' || action === 'minify' ? highlightJSON : null);
      const verb = action === 'beautify' ? 'Beautified' : action === 'minify' ? 'Minified' : 'Converted to ' + String(action).toUpperCase();
      ctx.status('ok', what + ' \u00b7 ' + verb + ' in ' + (ms + performance.now() - t0).toFixed(1) + ' ms');
    }

    input.setHighlighter(highlightJSON);
    ctx.onPrimaryShortcut(() => run('beautify'));
  },
};
