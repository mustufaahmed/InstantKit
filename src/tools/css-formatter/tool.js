// @ts-check
/**
 * CSS Formatter — UI. Processing lives in ./core.js and runs in ./worker.js (js-beautify is
 * imported lazily there; the minifier is built in).
 */
import { createWorker } from '../../ui/workers.js';
import { mountFormatter } from '../_shared-formatters/ui.js';

/** @type {import('../../registry/types.js').ToolModule} */
export default {
  mount(ctx) {
    const worker = createWorker(() => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }),
      { fallback: (payload) => import('./core.js').then((m) => m.run(payload)) });
    ctx.onCleanup(() => worker.dispose());

    mountFormatter(ctx, {
      tool: 'css',
      name: 'CSS',
      ext: 'css',
      mime: 'text/css',
      accept: '.css,.scss,.less,text/css,text/plain',
      placeholder: 'Paste or type CSS to beautify or minify\u2026\n\n.card>h2{margin:0 0 8px;color:#333}@media (max-width:600px){.card{padding:8px}}',
      emptyMessage: 'Input is empty. Paste or upload some CSS first.',
      ops: ['beautify', 'minify'],
      optionGroups: [{ label: 'Options', options: [
        { key: 'indent', def: '2', item: { type: 'select', id: 'optIndent', label: 'Indentation',
          options: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tab' }] } },
        { key: 'keepLicense', def: true, item: { type: 'checkbox', id: 'optKeepLicense', label: 'Minify: keep /*! comments' } },
      ] }],
      engine: () => worker,
      preload: [{ engine: worker, payload: { tool: 'css', op: 'load' } }],
    });
  },
};
