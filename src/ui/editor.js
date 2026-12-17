// @ts-check
/**
 * Code editor: a <textarea> layered over an optional highlighted <pre>, with a line-number
 * gutter. Ported from the original JSON Formatter editor (same behaviour: wrapped lines are
 * numbered once, only visible numbers are rendered, huge texts fall back to plain mode).
 * Follows the editor preferences on <html>: data-code-size, data-wrap, data-lines.
 * User text is only ever placed in the textarea value or escaped by the highlighter.
 */

const PAD_X = 12; // must match .editor .code padding in components.css
const SIMPLE_LINE = /^[\x20-\x7e]*$/;
const MEASURE_LIMIT = 20000;
export const HIGHLIGHT_LIMIT = 200000;

/** @type {Set<() => void>} */
const prefListeners = new Set();
let observer = /** @type {MutationObserver | null} */ (null);
function watchPrefs() {
  if (observer || typeof MutationObserver === 'undefined') return;
  observer = new MutationObserver(() => prefListeners.forEach((fn) => fn()));
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-wrap', 'data-lines', 'data-code-size'] });
}

/**
 * @typedef {Object} EditorOptions
 * @property {string} label                      Accessible name.
 * @property {string} [placeholder]
 * @property {boolean} [readOnly]
 * @property {string} [id]                       id for the textarea.
 * @property {(value: string) => void} [onInput]
 * @property {((text: string) => string) | null} [highlight]  Returns HTML; MUST escape the text.
 * @property {AbortSignal} [signal]              Removes listeners when aborted.
 *
 * @typedef {ReturnType<typeof createEditor>} Editor
 */

/**
 * @param {HTMLElement} host
 * @param {EditorOptions} opts
 */
export function createEditor(host, opts) {
  host.classList.add('editor');
  host.innerHTML =
    '<div class="gutter" aria-hidden="true"><div class="gutter-inner"></div></div>' +
    '<div class="code"><pre class="hl" aria-hidden="true"></pre><div class="mirror" aria-hidden="true"></div>' +
    '<textarea spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off"></textarea></div>';
  const gutter = /** @type {HTMLElement} */ (host.querySelector('.gutter-inner'));
  const pre = /** @type {HTMLElement} */ (host.querySelector('pre'));
  const mirror = /** @type {HTMLElement} */ (host.querySelector('.mirror'));
  const ta = /** @type {HTMLTextAreaElement} */ (host.querySelector('textarea'));
  ta.placeholder = opts.placeholder || '';
  ta.readOnly = !!opts.readOnly;
  ta.setAttribute('aria-label', opts.label);
  if (opts.id) ta.id = opts.id;
  if (opts.readOnly) ta.setAttribute('aria-readonly', 'true');

  /** @type {((text: string) => string) | null} */
  let highlighter = opts.highlight || null;
  let lines = 1;
  let errLine = 0;
  let rowTops = new Int32Array([0, 1]);
  let charW = 0;
  let lineH = 20;
  let wrap = true;

  function readPrefs() {
    const root = document.documentElement;
    wrap = root.dataset.wrap !== 'off';
    host.classList.toggle('nowrap', !wrap);
    host.classList.toggle('no-lines', root.dataset.lines === 'off');
    lineH = parseFloat(getComputedStyle(host).lineHeight) || 20;
    charW = 0; // font size may have changed
  }

  function measureRows() {
    const parts = ta.value.split('\n');
    lines = parts.length;
    const rows = new Int32Array(lines).fill(1);
    const width = ta.clientWidth;
    if (width > 0 && wrap) {
      const avail = width - PAD_X * 2;
      pre.style.width = width + 'px';
      mirror.style.width = avail + 'px';
      if (!charW) {
        const probe = document.createElement('span');
        probe.style.whiteSpace = 'pre';
        probe.textContent = '0'.repeat(200);
        mirror.appendChild(probe);
        charW = probe.getBoundingClientRect().width / 200;
        mirror.textContent = '';
      }
      const cols = Math.max(1, Math.floor(avail / charW + 0.01));
      const complex = [];
      for (let k = 0; k < lines; k++) {
        const len = parts[k].length;
        if (len > cols) rows[k] = Math.ceil(len / cols);
        if (len && !SIMPLE_LINE.test(parts[k])) complex.push(k);
      }
      if (complex.length && complex.length <= MEASURE_LIMIT) {
        const frag = document.createDocumentFragment();
        for (const k of complex) {
          const d = document.createElement('div');
          d.textContent = parts[k];
          frag.appendChild(d);
        }
        mirror.appendChild(frag);
        const kids = mirror.children;
        for (let j = 0; j < complex.length; j++) rows[complex[j]] = Math.max(1, Math.round(kids[j].getBoundingClientRect().height / lineH));
        mirror.textContent = '';
      }
    } else if (!wrap) {
      pre.style.width = '';
    }
    rowTops = new Int32Array(lines + 1);
    for (let k = 0; k < lines; k++) rowTops[k + 1] = rowTops[k] + rows[k];
  }

  function renderGutter() {
    const top = ta.scrollTop;
    const firstRow = Math.floor(top / lineH);
    let lo = 0;
    let hi = lines - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (rowTops[mid] <= firstRow) lo = mid; else hi = mid - 1;
    }
    const endRow = firstRow + Math.ceil(ta.clientHeight / lineH) + 2;
    let html = '';
    for (let k = lo; k < lines && rowTops[k] < endRow; k++) {
      const n = k + 1;
      html += (n === errLine ? '<span class="err">' + n + '</span>' : n) + '\n'.repeat(rowTops[k + 1] - rowTops[k]);
    }
    gutter.innerHTML = html;
    gutter.style.minWidth = 'calc(' + String(lines).length + 'ch + 18px)';
    gutter.style.transform = 'translateY(' + (rowTops[lo] * lineH - top) + 'px)';
  }

  function sync() {
    pre.style.transform = 'translate(' + -ta.scrollLeft + 'px,' + -ta.scrollTop + 'px)';
    renderGutter();
  }

  function refresh() {
    const text = ta.value;
    const plain = !highlighter || text.length > HIGHLIGHT_LIMIT;
    host.classList.toggle('plain', plain);
    pre.innerHTML = plain || !highlighter ? '' : highlighter(text) + '\n';
    measureRows();
    sync();
  }

  const signal = opts.signal;
  let lastW = -1;
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => {
    if (ta.clientWidth !== lastW) { lastW = ta.clientWidth; measureRows(); }
    sync();
  }) : null;
  if (ro) ro.observe(host);
  const onPrefs = () => { readPrefs(); refresh(); };
  watchPrefs();
  prefListeners.add(onPrefs);
  if (signal) signal.addEventListener('abort', () => { prefListeners.delete(onPrefs); if (ro) ro.disconnect(); }, { once: true });

  ta.addEventListener('scroll', sync);
  ta.addEventListener('input', () => {
    errLine = 0;
    refresh();
    if (opts.onInput) opts.onInput(ta.value);
  });
  readPrefs();
  refresh();

  return {
    ta,
    host,
    get value() { return ta.value; },
    /**
     * Replace the text (keeps the highlighter unless one is given; null = plain).
     * @param {string} text
     * @param {((text: string) => string) | null} [highlight]
     */
    set(text, highlight) {
      ta.value = text;
      if (highlight !== undefined) highlighter = highlight;
      errLine = 0;
      ta.scrollTop = 0;
      ta.scrollLeft = 0;
      refresh();
    },
    /** Re-render highlighting without touching text, caret or scroll. */
    rehighlight() {
      const st = ta.scrollTop;
      refresh();
      ta.scrollTop = st;
      sync();
    },
    /** @param {((text: string) => string) | null} fn */
    setHighlighter(fn) { highlighter = fn; refresh(); },
    /** Mark a 1-based line as erroneous; select the character at pos and scroll to it. @param {number} line @param {number} [pos] */
    markError(line, pos) {
      errLine = line;
      refresh();
      if (pos !== undefined && pos !== null) {
        ta.focus();
        ta.setSelectionRange(pos, Math.min(pos + 1, ta.value.length));
      }
      ta.scrollTop = Math.max(0, rowTops[Math.max(0, Math.min(lines, line) - 1)] * lineH - ta.clientHeight / 2);
      sync();
    },
    clearError() { if (errLine) { errLine = 0; refresh(); } },
    relayout() { measureRows(); sync(); },
    focus() { ta.focus(); },
  };
}

/** Count lines in a string. @param {string} s */
export function countLines(s) {
  let c = 1;
  for (let i = s.indexOf('\n'); i !== -1; i = s.indexOf('\n', i + 1)) c++;
  return c;
}

/** "12 lines · 3.4 KB" summary. @param {string} text */
export function textMeta(text) {
  if (!text) return '';
  const c = countLines(text);
  return c.toLocaleString() + (c === 1 ? ' line' : ' lines') + ' \u00b7 ' + sizeLabel(text.length);
}

/** @param {number} n @param {string} [unit] */
export function sizeLabel(n, unit = 'chars') {
  if (n < 1024) return n + ' ' + unit;
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1048576).toFixed(1) + ' MB';
}
