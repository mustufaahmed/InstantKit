// @ts-check
/**
 * Regex Tester — UI. Matching lives in ./core.js and runs in a Web Worker with a time limit:
 * a runaway pattern (catastrophic backtracking) is stopped by terminating the worker. The
 * worker is a classic Blob worker built from core.js's own source, so it can be re-created
 * any number of times, also offline. User patterns are only ever compiled with RegExp;
 * nothing is evaluated.
 * Original behaviour kept: live matching as you type, flags g i m s u v y d (u/v exclusive),
 * /pattern/flags literal, syntax errors under the pattern, match highlighting in the test
 * string, match table with numbered/named groups and positions, replace with $ patterns,
 * Copy/Download matches as JSON, Copy/Download the replacement, Paste, Upload (+ drop),
 * Reset (flags + replacement), Clear, Ctrl/Cmd+Enter (run now).
 */
import { supportedFlags, compile, run as runLocal, workerSource, ALL_FLAGS } from './core.js';
import { createIoWorkspace, standardActions, PREVIEW_LIMIT } from '../../templates/io.js';
import { createEditor, textMeta } from '../../ui/editor.js';
import { button } from '../../ui/components.js';
import { h, escapeHtml } from '../../ui/dom.js';
import { copyText, downloadFile } from '../../ui/io.js';
import { createWorker, TimeoutError, CancelledError } from '../../ui/workers.js';

const TIMEOUT = 1500; // ms before a runaway (catastrophic backtracking) pattern is stopped
const LIMIT = 10000; // matches collected
const ROWS = 1000; // matches rendered in the table
const HIGHLIGHT_MAX = 200000; // the editor does not highlight texts longer than this
const DEFAULT_FLAGS = 'g';
/** @type {Record<string, string>} */
const FLAG_INFO = {
  g: 'global: find all matches',
  i: 'ignore case',
  m: 'multiline: ^ and $ match at line breaks',
  s: 'dotAll: . also matches line breaks',
  u: 'unicode: code points, \\p{\u2026} escapes',
  v: 'unicodeSets: u plus set operations in [ ]',
  y: 'sticky: match only at lastIndex',
  d: 'indices: report capture group positions',
};

/** @param {string} s */
function clip(s) { return s.length > 300 ? s.slice(0, 300) + '\u2026 (' + s.length.toLocaleString() + ' chars)' : s; }

/** @type {import('../../registry/types.js').ToolModule} */
export default {
  styles: [new URL('./tool.css', import.meta.url)],
  mount(ctx) {
    /** @type {{ text: string, matches: any[], res: any } | null} */
    let last = null; // latest successful run
    let replacedText = '';
    /** @type {any} */
    let timer = 0; // debounce for live matching
    /** @type {ReturnType<typeof createIoWorkspace>} */
    let ws;
    const std = standardActions(ctx, () => ws);
    const ACCEPT = 'text/*,.txt,.log,.csv';

    /** @param {string} text @param {string} what */
    async function copy(text, what) {
      if (!text) { ctx.status('error', 'Nothing to copy yet'); return; }
      if (await copyText(text)) ctx.status('ok', what + ' copied to clipboard');
      else ctx.status('error', 'Copy failed. Select the text and press Ctrl+C.');
    }
    /** @param {string} text @param {string} filename @param {string} mime */
    function download(text, filename, mime) {
      if (!text) { ctx.status('error', 'Nothing to download yet'); return; }
      downloadFile(text, filename, mime);
      ctx.status('ok', 'Downloaded ' + filename);
    }

    /* ---------- Pattern (above the test string) ---------- */
    const pattern = h('input', {
      type: 'text', id: 'pattern', class: 'input mono', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off',
      'aria-label': 'Pattern', placeholder: 'e.g. (?<year>\\d{4})-(\\d{2})',
    });
    const literal = h('span', { class: 'meta mono rx-literal', id: 'literal' });
    const flagText = h('span', { class: 'mono rx-flagtext', id: 'flagText' }, DEFAULT_FLAGS);
    const patternError = h('p', { class: 'hint', id: 'patternError', role: 'alert' });
    const patternBlock = h('div', { class: 'rx-pattern-block' },
      h('div', { class: 'rx-pattern-label' }, h('label', { for: 'pattern' }, 'Regular expression'), literal),
      h('div', { class: 'rx-pattern' }, h('span', { class: 'rx-slash', 'aria-hidden': 'true' }, '/'), pattern,
        h('span', { class: 'rx-slash', 'aria-hidden': 'true' }, '/'), flagText),
      patternError);

    /* ---------- Flags (toolbar) ---------- */
    const supported = supportedFlags();
    /** @type {Record<string, HTMLInputElement>} */
    const flagBoxes = {};
    const flagItems = supported.map((f) => {
      const cb = h('input', { type: 'checkbox', id: 'flag-' + f, value: f, checked: DEFAULT_FLAGS.includes(f) });
      flagBoxes[f] = cb;
      cb.addEventListener('change', () => {
        // u and v cannot be combined.
        if (cb.checked && (f === 'u' || f === 'v')) {
          const other = flagBoxes[f === 'u' ? 'v' : 'u'];
          if (other) other.checked = false;
        }
        onChange();
      });
      return /** @type {import('../../ui/toolbar.js').ToolbarCustom} */ ({ type: 'custom',
        el: h('label', { class: 'check rx-flag', for: 'flag-' + f, title: FLAG_INFO[f] }, cb, h('code', null, f), ' ' + FLAG_INFO[f].split(':')[0]) });
    });
    const flags = () => ALL_FLAGS.filter((f) => flagBoxes[f] && flagBoxes[f].checked).join('');

    /* ---------- Matches + Replace (output) ---------- */
    const matchHint = h('p', { class: 'hint', id: 'matchHint' }, 'Enter a pattern and a test string. Matching runs in the background as you type.');
    const matchBody = h('tbody');
    const matchTable = h('table', { class: 'kv rx-table', id: 'matchTable', hidden: true, 'aria-label': 'Matches' },
      h('thead', null, h('tr', null, ['#', 'Position', 'Match', 'Groups'].map((x) => h('th', { scope: 'col' }, x)))), matchBody);
    const results = h('div', { class: 'rx-results' }, matchHint, matchTable);
    const replacement = h('input', {
      type: 'text', id: 'replacement', class: 'input mono', spellcheck: 'false', autocomplete: 'off', placeholder: 'e.g. $2/$1 or $<year>',
    });
    const replaceMeta = h('span', { class: 'meta', id: 'outputMeta' });
    const outputHost = h('div', { id: 'outputEditor' });
    const replaceSection = h('section', { class: 'rx-replace', 'aria-labelledby': 'replaceTitle' },
      h('div', { class: 'rx-sub-head' }, h('h3', { id: 'replaceTitle' }, 'Replace'), replaceMeta,
        h('div', { class: 'actions' },
          button({ label: 'Copy', id: 'btnCopy', icon: 'copy', size: 'sm', onClick: () => copy(replacedText, 'Replacement result') }),
          button({ label: 'Download', id: 'btnDownload', icon: 'download', size: 'sm', onClick: () => download(replacedText, 'replaced.txt', 'text/plain') }))),
      h('div', { class: 'field rx-replace-row' }, h('label', { for: 'replacement' }, 'Replacement ($1, $<name>, $&, $$ are supported)'), replacement),
      outputHost);
    const outBody = h('div', { class: 'rx-out' }, results, replaceSection);

    ws = createIoWorkspace(ctx, {
      input: {
        title: 'Test string',
        label: 'Test string',
        placeholder: 'Type or paste the text to test against\u2026\n\nReleased 2024-01 and 2025-06; Gr\u00fc\u00dfe \u4e16\u754c \ud83d\udc4b',
        accept: ACCEPT,
        highlight,
        before: patternBlock,
        onInput: () => onChange(),
      },
      output: {
        title: 'Matches', copy: false, download: null, body: outBody,
        headActions: [
          button({ label: 'Copy', id: 'btnCopyMatches', icon: 'copy', size: 'sm', title: 'Copy the matches as JSON', onClick: () => copy(matchesJson(), 'Matches (JSON)') }),
          button({ label: 'Download', id: 'btnDownloadMatches', icon: 'download', size: 'sm', title: 'Download the matches as JSON', onClick: () => download(matchesJson(), 'regex-matches.json', 'application/json') }),
        ],
      },
      toolbar: [
        { label: 'Input', items: [std.paste(), std.upload(ACCEPT)] },
        { label: 'Flags', items: flagItems },
        { label: 'Reset', items: [
          { type: 'button', id: 'btnReset', label: 'Reset', icon: 'rotate-ccw', title: 'Restore default flags and clear the replacement', onClick: resetOptions },
          { type: 'button', id: 'btnClear', label: 'Clear', icon: 'trash-2', variant: 'danger', title: 'Empty the pattern, test string and replacement', onClick: clearAll },
        ] },
      ],
    });
    const input = /** @type {import('../../ui/editor.js').Editor} */ (ws.input);
    // The panel-head meta shows the match count (old id kept); #outputMeta belongs to the replacement.
    const matchMeta = ws.output.meta;
    matchMeta.id = 'matchMeta';
    const output = createEditor(outputHost, {
      label: 'Replacement result', placeholder: 'The test string with every match replaced appears here', readOnly: true, signal: ctx.signal,
    });

    /** @param {string} text */
    function setReplaced(text) {
      replacedText = text;
      if (text.length > PREVIEW_LIMIT) {
        output.set(text.slice(0, PREVIEW_LIMIT) + '\n\n\u2026 preview truncated \u2014 use Copy or Download for the full output \u2026', null);
        replaceMeta.textContent = textMeta(text) + ' \u00b7 preview';
      } else {
        output.set(text, null);
        replaceMeta.textContent = textMeta(text);
      }
    }

    /* ---------- Highlighting ---------- */
    /** @param {string} text */
    function highlight(text) {
      if (!last || last.text !== text || !last.matches.length) return escapeHtml(text);
      let out = '';
      let pos = 0;
      last.matches.forEach((m, i) => {
        if (m.index < pos) return;
        out += escapeHtml(text.slice(pos, m.index));
        if (m.end === m.index) out += '<mark class="zero"></mark>';
        else out += '<mark' + (i % 2 ? ' class="alt"' : '') + '>' + escapeHtml(text.slice(m.index, m.end)) + '</mark>';
        pos = m.end;
      });
      return out + escapeHtml(text.slice(pos));
    }

    /* ---------- Matching (in a Web Worker with a time limit) ---------- */
    /** @type {string | null} */
    let workerUrl = null;
    try {
      workerUrl = URL.createObjectURL(new Blob([workerSource()], { type: 'text/javascript' }));
    } catch (e) {
      workerUrl = null; // cannot build it: createWorker falls back to the main thread
    }
    const worker = createWorker(() => {
      if (!workerUrl) throw new Error('Web Workers are unavailable');
      return new Worker(workerUrl);
    }, { fallback: (p) => runLocal(p) });
    worker.warm();
    ctx.onCleanup(() => { worker.dispose(); if (workerUrl) URL.revokeObjectURL(workerUrl); clearTimeout(timer); });
    let seq = 0;
    let busy = false;
    let ready = false; // the worker has loaded and answered at least once

    /** @param {'' | 'error' | 'warn'} kind @param {string} [msg] */
    function setPatternMessage(kind, msg) {
      patternError.className = 'hint' + (kind ? ' ' + kind : '');
      patternError.textContent = msg || '';
      pattern.classList.toggle('invalid', kind === 'error');
    }

    function showLiteral() {
      const p = pattern.value;
      flagText.textContent = flags();
      literal.textContent = p ? '/' + p.replace(/\//g, '\\/') + '/' + flags() : '';
    }

    /** @param {string} hint */
    function clearResults(hint) {
      last = null;
      matchTable.hidden = true;
      matchBody.textContent = '';
      matchHint.hidden = false;
      matchHint.textContent = hint;
      matchMeta.textContent = '';
      setReplaced('');
      input.rehighlight();
    }

    async function run() {
      clearTimeout(timer);
      const p = pattern.value;
      const fl = flags();
      const text = input.value;
      const repl = replacement.value;
      const my = ++seq;
      showLiteral();
      // A newer request supersedes a still-running one: stop it, unless the worker is still
      // starting up (then the stale result is simply ignored when it arrives).
      if (busy && ready) { worker.cancel(); ready = false; }
      if (!p) {
        setPatternMessage('', '');
        clearResults('Enter a pattern and a test string. Matching runs in the background as you type.');
        ctx.status('', 'Enter a regular expression to start matching');
        return;
      }
      try {
        compile(p, fl); // compiling is fast and safe; report syntax errors immediately
      } catch (e) {
        const msg = /** @type {Error} */ (e).message;
        setPatternMessage('error', msg);
        clearResults('Fix the pattern to see matches.');
        ctx.status('error', 'Invalid regular expression: ' + msg);
        return;
      }
      setPatternMessage('', '');
      const t0 = performance.now();
      let res;
      busy = true;
      try {
        res = await worker.call({ pattern: p, flags: fl, text, replacement: repl, limit: LIMIT }, { timeout: TIMEOUT });
      } catch (e) {
        const err = /** @type {any} */ (e);
        if (err instanceof TimeoutError) ready = false;
        else if (!(err instanceof CancelledError)) ready = true;
        if (my !== seq) return;
        busy = false;
        if (err instanceof TimeoutError) {
          setPatternMessage('error', 'Stopped after ' + TIMEOUT / 1000 + ' s. The pattern backtracks too much on this text (catastrophic backtracking), e.g. nested quantifiers like (a+)+.');
          clearResults('Matching was stopped: the pattern took too long.');
          ctx.status('error', 'Matching stopped after ' + TIMEOUT / 1000 + ' s: the pattern is too slow on this text (catastrophic backtracking). Simplify nested quantifiers.');
        } else if (!(err instanceof CancelledError)) {
          setPatternMessage('error', err.message);
          clearResults('Matching failed.');
          ctx.status('error', (err.name === 'SyntaxError' ? 'Invalid regular expression: ' : 'Matching failed: ') + err.message);
        }
        return;
      }
      ready = true;
      if (my !== seq) return;
      busy = false;
      render(res, text, performance.now() - t0);
    }

    /** @param {HTMLElement} td @param {string} label @param {string | null} value @param {number} [start] @param {number} [end] */
    function groupLine(td, label, value, start, end) {
      td.append(h('span', { class: 'g' },
        h('span', { class: 'gn' }, label),
        value === null ? h('span', { class: 'undef' }, 'undefined') : value === '' ? h('span', { class: 'empty' }, '(empty)') : h('span', null, clip(value)),
        start !== undefined && value !== null ? h('span', { class: 'pos' }, '[' + start + '\u2013' + end + ']') : null));
    }

    /** @param {any} res @param {string} text @param {number} ms */
    function render(res, text, ms) {
      last = { text, matches: res.matches, res };
      const n = res.matches.length;
      const frag = document.createDocumentFragment();
      for (const m of res.matches.slice(0, ROWS)) {
        const groups = h('td');
        m.groups.forEach((/** @type {any} */ g) => groupLine(groups, '$' + g.n, g.value, g.start, g.end));
        m.named.forEach((/** @type {any} */ g) => groupLine(groups, '<' + g.name + '>', g.value, g.start, g.end));
        if (!m.groups.length) { groups.textContent = '\u2014'; groups.className = 'empty'; }
        frag.append(h('tr', null,
          h('td', null, String(m.n)),
          h('td', { title: 'Start index ' + m.index + ', end index ' + m.end + ' (UTF-16 code units)' }, m.index + '\u2013' + m.end),
          h('td', null, m.text === '' ? h('span', { class: 'empty' }, '(empty match)') : h('span', { class: 'm' }, clip(m.text))),
          groups));
      }
      matchBody.replaceChildren(frag);
      matchTable.hidden = n === 0;
      matchHint.hidden = n !== 0 && n <= ROWS;
      matchHint.textContent = n === 0 ? 'No matches.' : 'Showing the first ' + ROWS.toLocaleString() + ' of ' + n.toLocaleString() + (res.truncated ? '+' : '') + ' matches. Copy or Download includes all of them.';
      if (n > ROWS) matchTable.after(matchHint);
      else matchTable.before(matchHint);
      const countText = res.truncated ? 'first ' + n.toLocaleString() + ' matches (limit reached)' : n.toLocaleString() + (n === 1 ? ' match' : ' matches');
      matchMeta.textContent = countText;
      setReplaced(res.replaced);
      input.rehighlight();

      const parts = [res.truncated ? 'Stopped after ' + n.toLocaleString() + ' matches (limit)' : n === 0 ? 'No matches' : countText.charAt(0).toUpperCase() + countText.slice(1)];
      if (res.groupCount) parts.push(res.groupCount + ' capture group' + (res.groupCount === 1 ? '' : 's') + (res.groupNames.length ? ' (' + res.groupNames.length + ' named)' : ''));
      if (!res.flags.includes('g') && n) parts.push('without the g flag only the first match is found');
      if (text.length > HIGHLIGHT_MAX) parts.push('highlighting is off for texts over 200,000 characters');
      parts.push(Math.max(1, Math.round(ms)) + ' ms');
      if (worker.usingFallback) parts.push('no timeout protection: Web Workers are unavailable, so a slow pattern can freeze this page');
      ctx.status(n ? 'ok' : '', parts.join(' \u00b7 '));
    }

    function onChange() {
      showLiteral();
      clearTimeout(timer);
      timer = setTimeout(run, 200);
    }

    function matchesJson() {
      if (!last || !last.matches.length) return '';
      const cur = last;
      return JSON.stringify({
        pattern: pattern.value,
        flags: cur.res.flags,
        count: cur.matches.length,
        truncated: cur.res.truncated,
        matches: cur.matches.map((m) => {
          /** @type {any} */
          const o = { index: m.index, end: m.end, match: m.text, groups: m.groups.map((/** @type {any} */ g) => (g.value === null ? null : g.value)) };
          if (m.named.length) {
            o.named = {};
            m.named.forEach((/** @type {any} */ g) => { o.named[g.name] = g.value; });
          }
          return o;
        }),
      }, null, 2);
    }

    function resetOptions() {
      supported.forEach((f) => { flagBoxes[f].checked = DEFAULT_FLAGS.includes(f); });
      replacement.value = '';
      run();
      ctx.status('', 'Flags and replacement reset to defaults');
    }

    function clearAll() {
      pattern.value = '';
      replacement.value = '';
      input.set('');
      ws.inputMeta.textContent = '';
      input.clearError();
      run();
      ctx.status('', 'Ready');
      pattern.focus();
    }

    pattern.addEventListener('input', onChange, { signal: ctx.signal });
    replacement.addEventListener('input', onChange, { signal: ctx.signal });
    ctx.onPrimaryShortcut(() => {
      if (!pattern.value) ctx.status('error', 'The pattern is empty. Type a regular expression first.');
      else run();
    });
    showLiteral();
  },
};
