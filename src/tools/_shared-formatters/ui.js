// @ts-check
/**
 * UI wiring shared by the SQL, HTML, CSS and JavaScript formatters (port of js/tools/formatter-ui.js).
 * Each tool's tool.js creates its own worker(s) and calls mountFormatter(ctx, cfg).
 *
 * Formatting runs in the tool's module worker so large inputs never block the page; when
 * workers are unavailable the same core runs on the main thread (createWorker fallback).
 * Input is text only: never executed or rendered.
 */
import { createIoWorkspace, standardActions } from '../../templates/io.js';
import { sizeLabel, countLines } from '../../ui/editor.js';
import { whenIdle } from '../../ui/dom.js';
import { TimeoutError, CancelledError } from '../../ui/workers.js';

/** Same limit as the original pages. */
export const TIMEOUT = 120000;

/**
 * @typedef {ReturnType<typeof import('../../ui/workers.js').createWorker>} Engine
 * @typedef {'beautify' | 'minify'} Op
 *
 * @typedef {Object} FormatterOption   A toolbar control whose value is passed to core.run() as options[key].
 * @property {string} key
 * @property {string | boolean} def    Default (Reset restores it).
 * @property {import('../../ui/toolbar.js').ToolbarSelect | import('../../ui/toolbar.js').ToolbarCheckbox} item  Without value/checked/onChange.
 *
 * @typedef {Object} FormatterConfig
 * @property {'sql' | 'html' | 'css' | 'js'} tool
 * @property {string} name             'SQL', 'HTML', …
 * @property {string} ext              Download extension.
 * @property {string} mime             Download MIME type.
 * @property {string} accept           File picker accept list.
 * @property {string} placeholder
 * @property {string} emptyMessage
 * @property {string} [outputTitle]
 * @property {Op[]} ops                Buttons #btnBeautify / #btnMinify.
 * @property {Partial<Record<Op, string>>} [labels]   Button labels (default Beautify / Minify).
 * @property {{ label: string, options: FormatterOption[] }[]} optionGroups
 * @property {(op: Op) => Engine} engine              Worker for an operation.
 * @property {{ engine: Engine, payload: any }[]} preload  Sent when idle so libraries load before going offline.
 */

/** @param {number} ms */
function fmtMs(ms) {
  return ms < 1000 ? ms.toFixed(1) + ' ms' : (ms / 1000).toFixed(2) + ' s';
}

/** @param {string} text */
function linesLabel(text) {
  const c = countLines(text);
  return c.toLocaleString() + (c === 1 ? ' line' : ' lines');
}

/**
 * @param {import('../../registry/types.js').ToolContext} ctx
 * @param {FormatterConfig} cfg
 */
export function mountFormatter(ctx, cfg) {
  /** @type {ReturnType<typeof createIoWorkspace>} */
  let ws;
  let lastOp = cfg.ops[0];
  /** @type {Op | null} operation that produced the current output */
  let outputOp = null;
  let seq = 0;
  const std = standardActions(ctx, () => ws);
  const options = cfg.optionGroups.flatMap((g) => g.options);
  const btnId = /** @param {Op} op */ (op) => (op === 'beautify' ? 'btnBeautify' : 'btnMinify');

  const rerun = () => { if (outputOp && input().value.trim()) run(outputOp); };

  /** @param {FormatterOption} opt @returns {import('../../ui/toolbar.js').ToolbarItem} */
  function optionItem(opt) {
    if (opt.item.type === 'checkbox') return { ...opt.item, checked: !!opt.def, onChange: rerun };
    return { ...opt.item, value: String(opt.def), onChange: rerun };
  }

  ws = createIoWorkspace(ctx, {
    input: {
      title: cfg.name + ' Input',
      label: cfg.name + ' input',
      placeholder: cfg.placeholder,
      accept: cfg.accept,
    },
    output: {
      title: cfg.outputTitle || 'Output',
      label: cfg.name + ' output',
      download: () => ({ filename: (outputOp === 'minify' ? 'minified.' : 'formatted.') + cfg.ext, mime: cfg.mime }),
    },
    toolbar: [
      { label: 'Input', items: [std.paste(), std.upload(cfg.accept)] },
      { label: cfg.ops.length > 1 ? 'Beautify or minify' : 'Format', items: cfg.ops.map((op, k) => {
        const label = (cfg.labels && cfg.labels[op]) || (op === 'beautify' ? 'Beautify' : 'Minify');
        return /** @type {import('../../ui/toolbar.js').ToolbarButton} */ ({
          type: 'button', id: btnId(op), label,
          icon: op === 'beautify' ? 'sparkles' : 'minimize-2',
          variant: k === 0 ? 'primary' : undefined,
          title: k === 0 ? label + ' (Ctrl/\u2318+Enter)' : undefined,
          onClick: () => run(op),
        });
      }) },
      ...cfg.optionGroups.map((g) => ({ label: g.label, items: g.options.map(optionItem) })),
      { label: 'Reset', items: [
        { type: 'button', id: 'btnReset', label: 'Reset', icon: 'rotate-ccw', title: 'Restore default options', onClick: resetOptions },
        std.clear(() => { seq++; setBusy(false); outputOp = null; }),
      ] },
    ],
  });

  function input() { return /** @type {import('../../ui/editor.js').Editor} */ (ws.input); }

  function readOptions() {
    /** @type {Record<string, string | boolean>} */
    const o = {};
    for (const opt of options) {
      const el = ws.toolbar.get(opt.item.id);
      o[opt.key] = opt.item.type === 'checkbox' ? el.checked : el.value;
    }
    return o;
  }

  /** @param {boolean} busy */
  function setBusy(busy) {
    for (const op of cfg.ops) ws.toolbar.get(btnId(op)).setAttribute('aria-busy', String(busy));
  }

  function resetOptions() {
    for (const opt of options) {
      const el = ws.toolbar.get(opt.item.id);
      if (opt.item.type === 'checkbox') el.checked = !!opt.def; else el.value = String(opt.def);
    }
    ctx.status('', 'Options reset to defaults');
    rerun();
  }

  /** @param {Op} op */
  async function run(op) {
    const ed = input();
    const text = ed.value;
    lastOp = op;
    const mine = ++seq;
    if (!text.trim()) {
      ws.output.clear();
      outputOp = null;
      ed.clearError();
      ctx.status('error', cfg.emptyMessage);
      return;
    }
    const doing = op === 'minify' ? 'Minifying' : 'Formatting';
    ctx.status('busy', doing + ' ' + sizeLabel(text.length) + ' of ' + cfg.name + '\u2026');
    setBusy(true);
    const t0 = performance.now();
    try {
      const res = await cfg.engine(op).call({ tool: cfg.tool, op, text, options: readOptions() }, { timeout: TIMEOUT });
      if (mine !== seq) return;
      const ms = performance.now() - t0;
      ws.output.set(res.text);
      outputOp = op;
      ed.clearError();
      let msg;
      if (op === 'minify') {
        const saved = text.length ? Math.round((1 - res.text.length / text.length) * 100) : 0;
        msg = 'Minified in ' + fmtMs(ms) + ' \u00b7 ' + sizeLabel(text.length) + ' \u2192 ' + sizeLabel(res.text.length) +
          (saved > 0 ? ' (' + saved + '% smaller)' : '');
      } else {
        msg = 'Formatted in ' + fmtMs(ms) + ' \u00b7 ' + linesLabel(res.text);
      }
      if (!res.text) msg += ' \u00b7 the result is empty (the input only had comments or whitespace)';
      ctx.status('ok', msg);
    } catch (err) {
      const e = /** @type {any} */ (err);
      if (mine !== seq || e instanceof CancelledError) return;
      ws.output.clear();
      outputOp = null;
      if (e instanceof TimeoutError) {
        ctx.status('error', 'Stopped: ' + doing.toLowerCase() + ' took longer than ' + TIMEOUT / 1000 + ' s. Try a smaller input.');
      } else {
        ctx.status('error', 'Cannot ' + (op === 'minify' ? 'minify' : 'format') + ' ' + cfg.name + ': ' + e.message);
        if (typeof e.line === 'number' && e.line > 0) ed.markError(e.line, typeof e.pos === 'number' ? e.pos : undefined);
      }
    } finally {
      if (mine === seq) setBusy(false);
    }
  }

  ctx.onPrimaryShortcut(() => run(lastOp));

  // Load the library (in the worker) once the page is idle, so the tool works offline afterwards.
  whenIdle(() => {
    if (ctx.signal.aborted) return; // unmounted before idle: do not spawn a worker
    for (const p of cfg.preload) p.engine.call(p.payload).catch(() => { /* retried on first use */ });
  });

  return { ws, run };
}
