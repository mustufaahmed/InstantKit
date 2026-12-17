// @ts-check
/**
 * HTML Formatter — UI. Processing lives in ./core.js and runs in ./worker.js (js-beautify is
 * imported lazily there). HTML is handled as text only: never rendered, loaded into the DOM or executed.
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
      tool: 'html',
      name: 'HTML',
      ext: 'html',
      mime: 'text/html',
      accept: '.html,.htm,.xhtml,.svg,text/html,text/plain',
      placeholder: 'Paste or type HTML to beautify or minify\u2026\n\n<ul><li><a href="/">Home</a></li><li>About</li></ul>',
      emptyMessage: 'Input is empty. Paste or upload some HTML first.',
      ops: ['beautify', 'minify'],
      optionGroups: [
        { label: 'Beautify options', options: [
          { key: 'indent', def: '2', item: { type: 'select', id: 'optIndent', label: 'Indentation',
            options: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tab' }] } },
          { key: 'wrap', def: '0', item: { type: 'select', id: 'optWrap', label: 'Wrap lines',
            options: [{ value: '0', label: 'Off' }, { value: '80', label: '80 columns' }, { value: '120', label: '120 columns' }] } },
          { key: 'indentInner', def: false, item: { type: 'checkbox', id: 'optIndentInner', label: 'Indent <head> and <body>' } },
        ] },
        { label: 'Minify options', options: [
          { key: 'removeComments', def: true, item: { type: 'checkbox', id: 'optRemoveComments', label: 'Minify: remove comments' } },
        ] },
      ],
      engine: () => worker,
      preload: [{ engine: worker, payload: { tool: 'html', op: 'load' } }],
    });
  },
};
