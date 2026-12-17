// @ts-check
/**
 * JavaScript Formatter — UI. Processing lives in ./core.js and runs in ./worker.js.
 * Two instances of the same worker are used, as before: one for js-beautify and one for
 * Terser (~500 KB, minifying large files takes seconds), so a long minify never blocks
 * beautifying. JavaScript is parsed and rewritten as text; it is never executed.
 */
import { createWorker } from '../../ui/workers.js';
import { mountFormatter } from '../_shared-formatters/ui.js';

/** @type {import('../../registry/types.js').ToolModule} */
export default {
  mount(ctx) {
    const fallback = (/** @type {any} */ payload) => import('./core.js').then((m) => m.run(payload));
    const formatWorker = createWorker(() => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), { fallback });
    const terserWorker = createWorker(() => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), { fallback });
    ctx.onCleanup(() => { formatWorker.dispose(); terserWorker.dispose(); });

    mountFormatter(ctx, {
      tool: 'js',
      name: 'JavaScript',
      ext: 'js',
      mime: 'text/javascript',
      accept: '.js,.mjs,.cjs,.jsx,text/javascript,application/javascript,text/plain',
      placeholder: 'Paste or type JavaScript to beautify or minify\u2026\n\nfunction greet(name){if(!name){return "Hello!"}return `Hello, ${name}!`}',
      emptyMessage: 'Input is empty. Paste or upload some JavaScript first.',
      ops: ['beautify', 'minify'],
      optionGroups: [
        { label: 'Beautify options', options: [
          { key: 'indent', def: '2', item: { type: 'select', id: 'optIndent', label: 'Indentation',
            options: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tab' }] } },
          { key: 'braceStyle', def: 'collapse', item: { type: 'select', id: 'optBraces', label: 'Braces',
            options: [{ value: 'collapse', label: 'Same line' }, { value: 'expand', label: 'Next line' }, { value: 'end-expand', label: 'End on next line' }] } },
        ] },
        { label: 'Minify options', options: [
          { key: 'compress', def: true, item: { type: 'checkbox', id: 'optCompress', label: 'Compress' } },
          { key: 'mangle', def: true, item: { type: 'checkbox', id: 'optMangle', label: 'Mangle names' } },
          { key: 'keepLicense', def: true, item: { type: 'checkbox', id: 'optKeepLicense', label: 'Keep /*! comments' } },
          { key: 'module', def: false, item: { type: 'checkbox', id: 'optModule', label: 'ES module' } },
        ] },
      ],
      engine: (op) => (op === 'minify' ? terserWorker : formatWorker),
      preload: [
        { engine: formatWorker, payload: { tool: 'js', op: 'load' } },
        { engine: terserWorker, payload: { tool: 'js', op: 'load-minify' } },
      ],
    });
  },
};
