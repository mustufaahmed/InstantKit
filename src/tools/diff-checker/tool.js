// @ts-check
/**
 * Code Difference Checker — UI. Logic lives in ./core.js (patience anchoring + Myers from the
 * local jsdiff bundle, word-level highlights, unified patch), run in a Web Worker with a
 * main-thread fallback and a timeout.
 * Kept from the original page: live compare (debounced, up to 200 000 characters), Compare
 * (Ctrl/Cmd+Enter), ignore whitespace (trailing / leading & trailing / all), ignore case,
 * side-by-side or unified view, context folding with expand, "Show more" paging, summary
 * badges, line-ending / final-newline / ignore-option notices, Upload per side (exact bytes
 * kept for CRLF reporting) and drag-and-drop, Swap sides, Reset, Clear, Copy unified diff,
 * Download .diff. Synchronized scrolling of the two inputs is an option (on by default).
 * User text is always escaped before it is put into the diff table.
 */
import { handle } from './core.js';
import { createCompareWorkspace } from '../../templates/compare.js';
import { h, escapeHtml, whenIdle } from '../../ui/dom.js';
import { button } from '../../ui/components.js';
import { textMeta, countLines } from '../../ui/editor.js';
import { copyText, downloadFile, readFileText } from '../../ui/io.js';
import { createWorker, CancelledError, TimeoutError } from '../../ui/workers.js';

const LIVE_LIMIT = 200000; // characters (both sides) for automatic live compare
const CONTEXT = 3; // unchanged lines shown around each change
const PAGE_ROWS = 1500; // table rows rendered per "show more"
const EXPAND_STEP = 500; // unchanged lines revealed per click on a fold
const TIMEOUT = 60000;

/** @type {Promise<any> | null} */
let diffLib = null;
const loadDiff = () => (diffLib ||= import('../../../vendor/diff.js').catch((e) => { diffLib = null; throw e; }));

/** @param {number} n @param {string} w */
const plural = (n, w) => n.toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's');

/**
 * @typedef {{ t: 'eq' | 'del' | 'add' | 'mod', a: number, b: number, l: string, r: string, ls?: [number, string][] | null, rs?: [number, string][] | null }} Row
 * @typedef {{ rows: Row[], stats: { added: number, deleted: number, modified: number, unchanged: number }, info: any }} Result
 */

/** @type {import('../../registry/types.js').ToolModule} */
export default {
  styles: [new URL('./tool.css', import.meta.url)],
  mount(ctx) {
    const signal = ctx.signal;
    const on = (/** @type {EventTarget} */ el, /** @type {string} */ type, /** @type {(e: any) => void} */ fn) => el.addEventListener(type, fn, { signal });

    const worker = createWorker(() => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), {
      fallback: async (payload) => handle(payload, await loadDiff()),
    });
    ctx.onCleanup(() => worker.dispose());
    // Start the worker and load the library for the fallback while online and idle.
    whenIdle(() => { worker.warm(); loadDiff().catch(() => {}); });

    const names = { a: 'original', b: 'modified' };
    // Textareas normalise CRLF to LF, so the exact text of an uploaded file is kept here and
    // used while the editor still shows that file unchanged (to report line-ending differences).
    /** @type {{ a: string | null, b: string | null }} */
    const raw = { a: null, b: null };
    let seq = 0;
    let busy = false;
    let busyBig = false;
    /** @type {Result | null} */
    let result = null;
    /** @type {({ k: 'row', i: number } | { k: 'fold', from: number, to: number })[]} */
    let items = [];
    let limit = PAGE_ROWS;
    /** @type {{ a: string, b: string, na: string, nb: string, patch: string } | null} */
    let patchCache = null;
    let suppressInput = false;

    /* ---------------- Workspace ---------------- */
    const fileLeft = /** @type {HTMLInputElement} */ (h('input', { type: 'file', id: 'fileLeft', hidden: true, tabindex: '-1', 'aria-hidden': 'true' }));
    const fileRight = /** @type {HTMLInputElement} */ (h('input', { type: 'file', id: 'fileRight', hidden: true, tabindex: '-1', 'aria-hidden': 'true' }));
    const summary = h('span', { id: 'summary', class: 'diff-summary', 'aria-live': 'polite' });
    const notices = h('div', { id: 'notices', class: 'diff-notices' });
    const diffOut = h('div', { id: 'diffOut', class: 'diff-out' });
    const resultBody = h('div', { class: 'panel-body diff-body', id: 'resultBody' }, notices, diffOut);
    const btnCompareCfg = { type: /** @type {const} */ ('button'), id: 'btnCompare', label: 'Compare', icon: 'diff', variant: /** @type {const} */ ('primary'), title: 'Compare (Ctrl/\u2318+Enter)', onClick: () => compare(false) };

    const ws = createCompareWorkspace(ctx, {
      a: { title: 'Original', id: 'leftEditor', label: 'Original text', placeholder: 'Paste or type the original text, or drop a file here\u2026',
        headActions: [button({ id: 'btnUploadLeft', label: 'Upload', icon: 'upload', size: 'sm', title: 'Open a local file (it is not uploaded anywhere)', onClick: () => fileLeft.click() }), fileLeft] },
      b: { title: 'Modified', id: 'rightEditor', label: 'Modified text', placeholder: 'Paste or type the modified text, or drop a file here\u2026',
        headActions: [button({ id: 'btnUploadRight', label: 'Upload', icon: 'upload', size: 'sm', title: 'Open a local file (it is not uploaded anywhere)', onClick: () => fileRight.click() }), fileRight] },
      onInput: () => { if (suppressInput) { suppressInput = false; return; } changed(); },
      onFile: (side, text, file) => { suppressInput = true; loaded(side, text, file); },
      toolbar: [
        { label: 'Compare', items: [btnCompareCfg] },
        { label: 'Options', items: [
          { type: 'select', id: 'optWhitespace', label: 'Ignore whitespace', value: 'none', onChange: optionChanged, options: [
            { value: 'none', label: 'No' }, { value: 'trailing', label: 'Trailing' }, { value: 'leading-trailing', label: 'Leading & trailing' }, { value: 'all', label: 'All whitespace changes' },
          ] },
          { type: 'select', id: 'optView', label: 'View', value: 'split', onChange: () => render(), options: [{ value: 'split', label: 'Side by side' }, { value: 'unified', label: 'Unified (inline)' }] },
          { type: 'checkbox', id: 'optCase', label: 'Ignore case', onChange: optionChanged },
          { type: 'checkbox', id: 'optLive', label: 'Live compare', checked: true, onChange: (v) => { if (v) changed(); } },
          { type: 'checkbox', id: 'optSync', label: 'Sync scroll', checked: true, title: 'Scroll both inputs together', onChange: (v) => ws.setSyncScroll(v) },
        ] },
        { label: 'Actions', items: [
          { type: 'button', id: 'btnSwap', label: 'Swap sides', icon: 'arrow-left-right', title: 'Swap the original and modified text', onClick: swap },
          { type: 'button', id: 'btnReset', label: 'Reset', icon: 'rotate-ccw', title: 'Restore default options', onClick: reset },
          { type: 'button', id: 'btnClear', label: 'Clear', icon: 'trash-2', variant: 'danger', onClick: clear },
        ] },
      ],
      result: {
        title: 'Differences',
        id: 'result',
        actions: [
          summary,
          button({ id: 'btnCopy', label: 'Copy unified diff', icon: 'copy', size: 'sm', title: 'Copy the changes as a unified diff', onClick: copyPatch }),
          button({ id: 'btnDownload', label: 'Download .diff', icon: 'download', size: 'sm', title: 'Download the changes as a .diff file', onClick: downloadPatch }),
        ],
        body: resultBody,
      },
    });
    ws.setSyncScroll(true);

    // Keep the original page's ids for the side titles and metas (#leftTitle, #leftMeta, …).
    for (const [side, prefix] of /** @type {const} */ ([['a', 'left'], ['b', 'right']])) {
      const panel = ws[side].panel;
      const title = /** @type {HTMLElement} */ (panel.querySelector('h2'));
      title.id = prefix + 'Title';
      panel.setAttribute('aria-labelledby', title.id);
      ws[side].meta.id = prefix + 'Meta';
    }
    const leftTitle = /** @type {HTMLElement} */ (ws.a.panel.querySelector('h2'));
    const rightTitle = /** @type {HTMLElement} */ (ws.b.panel.querySelector('h2'));
    const left = ws.a.editor;
    const right = ws.b.editor;
    const tb = ws.toolbar;
    const optWhitespace = /** @type {HTMLSelectElement} */ (tb.get('optWhitespace'));
    const optView = /** @type {HTMLSelectElement} */ (tb.get('optView'));
    const optCase = /** @type {HTMLInputElement} */ (tb.get('optCase'));
    const optLive = /** @type {HTMLInputElement} */ (tb.get('optLive'));
    const optSync = /** @type {HTMLInputElement} */ (tb.get('optSync'));
    const btnCompare = /** @type {HTMLButtonElement} */ (tb.get('btnCompare'));

    /** @param {'a' | 'b'} side */
    function textOf(side) {
      const ed = side === 'a' ? left : right;
      const r = raw[side];
      return r !== null && r.replace(/\r\n?/g, '\n') === ed.value ? r : ed.value;
    }

    const opts = () => ({ ignoreWhitespace: optWhitespace.value, ignoreCase: optCase.checked });

    function updateMeta() {
      ws.a.meta.textContent = textMeta(left.value);
      ws.b.meta.textContent = textMeta(right.value);
    }

    let liveTimer = /** @type {any} */ (0);
    ctx.onCleanup(() => clearTimeout(liveTimer));
    function changed() {
      updateMeta();
      if (optLive.checked && left.value.length + right.value.length <= LIVE_LIMIT) {
        clearTimeout(liveTimer);
        liveTimer = setTimeout(() => compare(true), 400);
      } else if (result) {
        ctx.status('', 'Text changed \u2014 press Compare (Ctrl+Enter) to update the differences');
      }
    }

    function optionChanged() {
      if (left.value || right.value) compare(true);
    }

    /* ---------------- Compare ---------------- */
    /** @param {boolean} live */
    async function compare(live) {
      clearTimeout(liveTimer);
      const a = textOf('a');
      const b = textOf('b');
      if (!a && !b) {
        seq++;
        clearResult();
        if (!live) ctx.status('error', 'Both inputs are empty. Paste, type or upload text on each side.');
        else ctx.status('', 'Ready');
        return;
      }
      const id = ++seq;
      // Drop a superseded large comparison (terminates the worker); small ones finish quickly.
      if (busy && busyBig) worker.cancel();
      const big = a.length + b.length > LIVE_LIMIT;
      busy = true;
      busyBig = big;
      btnCompare.disabled = true;
      if (big) ctx.status('busy', 'Comparing ' + countLines(a).toLocaleString('en-US') + ' and ' + countLines(b).toLocaleString('en-US') + ' lines\u2026');
      const t0 = performance.now();
      try {
        const res = /** @type {Result} */ (await worker.call({ op: 'compare', a, b, opts: opts() }, { timeout: TIMEOUT }));
        if (id !== seq) return;
        result = res;
        buildItems();
        render();
        report(res, performance.now() - t0);
      } catch (e) {
        if (id !== seq || e instanceof CancelledError) return;
        clearResult();
        ctx.status('error', e instanceof TimeoutError
          ? 'The comparison took longer than ' + TIMEOUT / 1000 + ' s and was stopped. Try smaller inputs.'
          : 'Comparison failed: ' + /** @type {Error} */ (e).message);
      } finally {
        if (id === seq) { busy = false; busyBig = false; btnCompare.disabled = false; }
      }
    }

    function clearResult() {
      result = null;
      items = [];
      summary.replaceChildren();
      notices.replaceChildren();
      diffOut.replaceChildren(h('p', { class: 'hint' }, 'Paste, type or upload text on both sides to see the differences.'));
    }

    /** @param {Result} res @param {number} ms */
    function report(res, ms) {
      const s = res.stats;
      const info = res.info;
      const badge = (/** @type {string} */ cls, /** @type {string} */ title, /** @type {string} */ text) => h('span', { class: 'badge' + (cls ? ' ' + cls : ''), title }, text);
      summary.replaceChildren(
        badge('ok', 'Added lines', '+' + s.added.toLocaleString('en-US') + ' added'), ' ',
        badge('error', 'Deleted lines', '\u2212' + s.deleted.toLocaleString('en-US') + ' deleted'), ' ',
        badge('warn', 'Modified lines', '~' + s.modified.toLocaleString('en-US') + ' modified'), ' ',
        badge('', 'Unchanged lines', s.unchanged.toLocaleString('en-US') + ' unchanged'));

      /** @type {[string, string][]} */
      const notes = [];
      const eol = (/** @type {number} */ n, /** @type {number} */ total) => (n === 0 ? 'LF' : n >= total - 1 ? 'CRLF' : 'mixed CRLF/LF');
      if (info.crlfA || info.crlfB) {
        const ea = eol(info.crlfA, info.linesA);
        const eb = eol(info.crlfB, info.linesB);
        notes.push(['info', ea === eb ? 'Both sides use ' + ea + ' line endings; compared as LF.'
          : 'Line endings differ (original: ' + ea + ', modified: ' + eb + '); they were normalised to LF before comparing.']);
      }
      if (info.finalNewlineA !== info.finalNewlineB && (info.linesA || info.linesB)) {
        notes.push(['info', (info.finalNewlineA ? 'Modified' : 'Original') + ' text has no newline at the end (shown in the unified diff as \u201c\\ No newline at end of file\u201d).']);
      }
      if (info.simplified) notes.push(['warn', 'Some regions were too different to align line by line within the time budget; they are shown as replaced blocks.']);
      const o = opts();
      if (info.noLineChanges && !info.identical && (o.ignoreWhitespace !== 'none' || o.ignoreCase)) {
        notes.push(['info', 'Differences exist but are hidden by the ignore options.']);
      }
      notices.replaceChildren(...notes.map(([k, t]) => h('p', { class: 'notice ' + k }, t)));

      const timing = ms >= 1000 ? ' in ' + (ms / 1000).toFixed(1) + ' s' : '';
      if (info.noLineChanges) {
        ctx.status('ok', info.identical ? 'No differences: the texts are identical' : 'No differences in the compared lines');
      } else {
        ctx.status('ok', 'Compared ' + plural(info.linesA, 'line') + ' with ' + plural(info.linesB, 'line') + timing + ': ' +
          plural(s.added, 'addition') + ', ' + plural(s.deleted, 'deletion') + ', ' + plural(s.modified, 'modification'));
      }
    }

    /* ---------------- Display items (context folding) ---------------- */
    function buildItems() {
      items = [];
      limit = PAGE_ROWS;
      const rows = /** @type {Result} */ (result).rows;
      let i = 0;
      while (i < rows.length) {
        if (rows[i].t !== 'eq') { items.push({ k: 'row', i }); i++; continue; }
        let j = i;
        while (j < rows.length && rows[j].t === 'eq') j++;
        const head = i === 0 ? 0 : CONTEXT; // context after the previous change
        const tail = j === rows.length ? 0 : CONTEXT; // context before the next change
        if (j - i > head + tail + 3) {
          for (let k = i; k < i + head; k++) items.push({ k: 'row', i: k });
          items.push({ k: 'fold', from: i + head, to: j - tail });
          for (let k = j - tail; k < j; k++) items.push({ k: 'row', i: k });
        } else {
          for (let k = i; k < j; k++) items.push({ k: 'row', i: k });
        }
        i = j;
      }
    }

    /** @param {number} idx */
    function expandFold(idx) {
      const f = items[idx];
      if (!f || f.k !== 'fold') return;
      const n = f.to - f.from;
      const show = n > EXPAND_STEP + 3 ? EXPAND_STEP : n;
      /** @type {typeof items} */
      const repl = [];
      for (let k = f.from; k < f.from + show; k++) repl.push({ k: 'row', i: k });
      if (show < n) repl.push({ k: 'fold', from: f.from + show, to: f.to });
      items.splice(idx, 1, ...repl);
      limit += show;
      render();
    }

    /* ---------------- Rendering (all user text is escaped) ---------------- */
    /** @param {[number, string][]} segs @param {string} cls */
    function segHtml(segs, cls) {
      let s = '';
      for (const [chg, text] of segs) s += chg ? '<mark class="' + cls + '">' + escapeHtml(text) + '</mark>' : escapeHtml(text);
      return s;
    }
    /** @param {Row} r */
    const leftHtml = (r) => (r.t === 'mod' && r.ls ? segHtml(r.ls, 'x-del') : escapeHtml(r.l));
    /** @param {Row} r */
    const rightHtml = (r) => (r.t === 'mod' && r.rs ? segHtml(r.rs, 'x-add') : escapeHtml(r.r));

    /** @param {number} idx @param {{ from: number, to: number }} f @param {number} cols */
    function foldRow(idx, f, cols) {
      const n = f.to - f.from;
      return '<tr class="d-fold"><td colspan="' + cols + '"><button type="button" class="fold-btn" data-fold="' + idx + '">\u22ef ' +
        plural(n, 'unchanged line') + (n > EXPAND_STEP + 3 ? ' \u2014 show ' + EXPAND_STEP : ' \u2014 show') + '</button></td></tr>';
    }

    /** @param {number} upto */
    function renderSplit(upto) {
      let s = '';
      const rows = /** @type {Result} */ (result).rows;
      for (let x = 0; x < upto; x++) {
        const it = items[x];
        if (it.k === 'fold') { s += foldRow(x, it, 4); continue; }
        const r = rows[it.i];
        switch (r.t) {
          case 'eq':
            s += '<tr><td class="ln">' + r.a + '</td><td class="code">' + escapeHtml(r.l) + '</td><td class="ln">' + r.b + '</td><td class="code">' + escapeHtml(r.r) + '</td></tr>';
            break;
          case 'del':
            s += '<tr class="d-del"><td class="ln">' + r.a + '</td><td class="code del">' + escapeHtml(r.l) + '</td><td class="ln"></td><td class="code none"></td></tr>';
            break;
          case 'add':
            s += '<tr class="d-add"><td class="ln"></td><td class="code none"></td><td class="ln">' + r.b + '</td><td class="code add">' + escapeHtml(r.r) + '</td></tr>';
            break;
          default:
            s += '<tr class="d-mod"><td class="ln">' + r.a + '</td><td class="code mod">' + leftHtml(r) + '</td><td class="ln">' + r.b + '</td><td class="code mod">' + rightHtml(r) + '</td></tr>';
        }
      }
      return '<table class="diff-table split"><colgroup><col class="c-ln"><col><col class="c-ln"><col></colgroup>' +
        '<thead><tr><th scope="col" colspan="2">' + escapeHtml(names.a) + '</th><th scope="col" colspan="2">' + escapeHtml(names.b) + '</th></tr></thead><tbody>' + s + '</tbody></table>';
    }

    /** @param {number} upto */
    function renderUnified(upto) {
      let s = '';
      const rows = /** @type {Result} */ (result).rows;
      /** @param {number | string} a @param {number | string} b @param {string} sign @param {string} cls @param {string} html */
      const line = (a, b, sign, cls, html) => '<tr class="' + cls + '"><td class="ln">' + a + '</td><td class="ln">' + b + '</td><td class="sign">' + sign + '</td><td class="code ' + cls.slice(2) + '">' + html + '</td></tr>';
      let x = 0;
      while (x < upto) {
        const it = items[x];
        if (it.k === 'fold') { s += foldRow(x, it, 4); x++; continue; }
        const r = rows[it.i];
        if (r.t === 'eq') { s += line(r.a, r.b, '', 'd-eq', escapeHtml(r.l)); x++; continue; }
        // Change block: all old lines, then all new lines.
        let y = x;
        while (y < upto) {
          const iy = items[y];
          if (iy.k !== 'row' || rows[iy.i].t === 'eq') break;
          y++;
        }
        for (let k = x; k < y; k++) {
          const q = rows[/** @type {{ i: number }} */ (items[k]).i];
          if (q.t !== 'add') s += line(q.a, '', '\u2212', q.t === 'mod' ? 'd-mod-del' : 'd-del', leftHtml(q));
        }
        for (let k = x; k < y; k++) {
          const q = rows[/** @type {{ i: number }} */ (items[k]).i];
          if (q.t !== 'del') s += line('', q.b, '+', q.t === 'mod' ? 'd-mod-add' : 'd-add', rightHtml(q));
        }
        x = y;
      }
      return '<table class="diff-table unified"><colgroup><col class="c-ln"><col class="c-ln"><col class="c-sign"><col></colgroup><tbody>' + s + '</tbody></table>';
    }

    function render() {
      if (!result) return;
      if (result.info.noLineChanges) {
        const both = result.info.linesA === 0 && result.info.linesB === 0;
        diffOut.replaceChildren(h('p', { class: 'notice ok diff-same' }, both ? 'Both inputs are empty.' : 'No differences' + (result.info.identical ? ' \u2014 the texts are identical.' : ' in the compared lines.')));
        return;
      }
      const upto = Math.min(limit, items.length);
      let html = optView.value === 'unified' ? renderUnified(upto) : renderSplit(upto);
      if (upto < items.length) {
        html += '<p class="diff-more"><button type="button" class="btn" id="btnMore">Show more (' + plural(items.length - upto, 'more row') + ')</button></p>';
      }
      diffOut.innerHTML = html; // every piece of user text above went through escapeHtml
    }

    on(diffOut, 'click', (e) => {
      const t = /** @type {HTMLElement} */ (e.target).closest('button');
      if (!t) return;
      if (t.id === 'btnMore') { limit += PAGE_ROWS; render(); return; }
      if (t.dataset.fold !== undefined) expandFold(parseInt(t.dataset.fold, 10));
    });

    /* ---------------- Unified diff (copy / download) ---------------- */
    async function getPatch() {
      const a = textOf('a');
      const b = textOf('b');
      if (!a && !b) { ctx.status('error', 'Both inputs are empty. Nothing to export.'); return null; }
      if (patchCache && patchCache.a === a && patchCache.b === b && patchCache.na === names.a && patchCache.nb === names.b) return patchCache.patch;
      try {
        const patch = /** @type {string} */ (await worker.call({ op: 'patch', a, b, nameA: names.a, nameB: names.b }, { timeout: TIMEOUT }));
        patchCache = { a, b, na: names.a, nb: names.b, patch };
        return patch;
      } catch (e) {
        if (e instanceof CancelledError) return null;
        ctx.status('error', e instanceof TimeoutError
          ? 'Building the unified diff took longer than ' + TIMEOUT / 1000 + ' s and was stopped. Try smaller inputs.'
          : 'Could not build the unified diff: ' + /** @type {Error} */ (e).message);
        return null;
      }
    }

    /** @param {string} patch */
    function hasHunks(patch) {
      if (patch.indexOf('\n@@ ') !== -1) return true;
      ctx.status('ok', 'No differences: the unified diff is empty');
      return false;
    }

    async function copyPatch() {
      const p = await getPatch();
      if (!p || !hasHunks(p)) return;
      if (await copyText(p)) ctx.status('ok', 'Unified diff copied to clipboard');
      else ctx.status('error', 'Copy failed. Use Download .diff instead.');
    }

    async function downloadPatch() {
      const p = await getPatch();
      if (!p || !hasHunks(p)) return;
      const base = names.b !== 'modified' ? names.b.replace(/\.[^.]*$/, '') : 'changes';
      downloadFile(p, base + '.diff', 'text/x-diff');
      ctx.status('ok', 'Downloaded ' + base + '.diff');
    }

    /* ---------------- Inputs and buttons ---------------- */
    /** @param {'a' | 'b'} side @param {string} text @param {File} file */
    function loaded(side, text, file) {
      raw[side] = text;
      names[side] = file.name;
      (side === 'a' ? leftTitle : rightTitle).textContent = (side === 'a' ? 'Original' : 'Modified') + ' \u2014 ' + file.name;
      compare(true);
    }

    /** @param {HTMLInputElement} input @param {'a' | 'b'} side */
    function wireFile(input, side) {
      on(input, 'change', async () => {
        const f = input.files && input.files[0];
        input.value = '';
        if (!f) return;
        try {
          const text = await readFileText(f);
          ws[side].set(text);
          loaded(side, text, f);
        } catch (e) {
          ctx.status('error', /** @type {Error} */ (e).message + '. Check that the file is readable text and try again.');
        }
      });
    }
    wireFile(fileLeft, 'a');
    wireFile(fileRight, 'b');

    function swap() {
      const a = left.value;
      ws.a.set(right.value);
      ws.b.set(a);
      [raw.a, raw.b] = [raw.b, raw.a];
      const n = names.a;
      names.a = names.b === 'modified' ? 'original' : names.b;
      names.b = n === 'original' ? 'modified' : n;
      const lt = (leftTitle.textContent || '').replace(/^Modified/, 'Original');
      leftTitle.textContent = (rightTitle.textContent || '').replace(/^Modified/, 'Original');
      rightTitle.textContent = lt.replace(/^Original/, 'Modified');
      if (left.value || right.value) compare(false);
      else ctx.status('', 'Sides swapped');
    }

    function clear() {
      seq++;
      clearTimeout(liveTimer);
      if (busy) { if (busyBig) worker.cancel(); busy = false; busyBig = false; btnCompare.disabled = false; }
      ws.a.set('');
      ws.b.set('');
      raw.a = null;
      raw.b = null;
      names.a = 'original';
      names.b = 'modified';
      leftTitle.textContent = 'Original';
      rightTitle.textContent = 'Modified';
      patchCache = null;
      clearResult();
      ctx.status('', 'Cleared');
      left.focus();
    }

    function reset() {
      optWhitespace.value = 'none';
      optCase.checked = false;
      optView.value = 'split';
      optLive.checked = true;
      optSync.checked = true;
      ws.setSyncScroll(true);
      if (left.value || right.value) compare(true).then(() => ctx.status('ok', 'Options reset to defaults'));
      else ctx.status('', 'Options reset to defaults');
    }

    ctx.onPrimaryShortcut(() => compare(false));
    clearResult();
  },
};
