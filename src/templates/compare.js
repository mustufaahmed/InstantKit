// @ts-check
/**
 * Template 2 — Comparison tools (code / text diff).
 *   toolbar
 *   original | modified       (resizable, optional synchronized scrolling)
 *   comparison result
 */
import { h } from '../ui/dom.js';
import { createEditor, textMeta } from '../ui/editor.js';
import { createToolbar } from '../ui/toolbar.js';
import { onFileDrop, readFileText } from '../ui/io.js';
import { createWorkspace } from './workspace.js';

/**
 * @typedef {import('../registry/types.js').ToolContext} ToolContext
 * @typedef {{ title: string, id: string, label?: string, placeholder?: string, headActions?: Node[] }} SideOpts
 *
 * @param {ToolContext} ctx
 * @param {{ a: SideOpts, b: SideOpts, onInput?: () => void, onFile?: (side: 'a' | 'b', text: string, file: File) => void, toolbar: import('../ui/toolbar.js').ToolbarGroup[], result: { title: string, id: string, actions?: Node[], body: HTMLElement } }} o
 */
export function createCompareWorkspace(ctx, o) {
  /** @param {'a' | 'b'} side @param {SideOpts} s */
  function side(side, s) {
    const meta = h('span', { class: 'meta', id: s.id + 'Meta' });
    const host = h('div', { id: s.id });
    const panel = h('section', { class: 'panel', id: s.id + 'Panel', 'aria-labelledby': s.id + 'Title' },
      h('div', { class: 'panel-head' }, h('h2', { id: s.id + 'Title' }, s.title), meta, s.headActions ? h('div', { class: 'actions' }, ...s.headActions) : null),
      host);
    const editor = createEditor(host, {
      label: s.label || s.title, placeholder: s.placeholder, signal: ctx.signal,
      onInput: (v) => { meta.textContent = textMeta(v); if (o.onInput) o.onInput(); },
    });
    onFileDrop(host, async (files) => {
      try {
        const text = await readFileText(files[0]);
        editor.set(text);
        meta.textContent = textMeta(text);
        if (o.onFile) o.onFile(side, text, files[0]);
        if (o.onInput) o.onInput();
      } catch (e) { ctx.status('error', /** @type {Error} */ (e).message); }
    }, ctx.signal);
    return {
      panel, editor, meta,
      /** @param {string} text */
      set(text) { editor.set(text); meta.textContent = textMeta(text); },
    };
  }

  const a = side('a', o.a);
  const b = side('b', o.b);
  const resultMeta = h('span', { class: 'meta', id: o.result.id + 'Meta' });
  const result = h('section', { class: 'panel', id: o.result.id + 'Panel', 'aria-labelledby': o.result.id + 'Title' },
    h('div', { class: 'panel-head' }, h('h2', { id: o.result.id + 'Title' }, o.result.title), resultMeta,
      o.result.actions ? h('div', { class: 'actions' }, ...o.result.actions) : null),
    o.result.body);
  const toolbar = createToolbar(o.toolbar, { label: ctx.entry.name + ' actions' });
  const ws = createWorkspace(ctx, { template: 'compare', toolbar, a: a.panel, b: b.panel, c: result });

  // Synchronized scrolling (proportional) between the two inputs, when enabled.
  let syncOn = false;
  let lock = false;
  /** @param {HTMLTextAreaElement} from @param {HTMLTextAreaElement} to */
  const follow = (from, to) => {
    if (!syncOn || lock) return;
    lock = true;
    const max = from.scrollHeight - from.clientHeight;
    to.scrollTop = max > 0 ? (from.scrollTop / max) * (to.scrollHeight - to.clientHeight) : 0;
    requestAnimationFrame(() => { lock = false; });
  };
  a.editor.ta.addEventListener('scroll', () => follow(a.editor.ta, b.editor.ta), { signal: ctx.signal });
  b.editor.ta.addEventListener('scroll', () => follow(b.editor.ta, a.editor.ta), { signal: ctx.signal });

  return {
    ws, toolbar, a, b, result, resultMeta,
    /** @param {boolean} on */
    setSyncScroll(on) { syncOn = on; },
  };
}
