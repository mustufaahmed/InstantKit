// @ts-check
/**
 * Cron Expression Generator — UI. Logic lives in ./core.js (parser, validator, DST-aware
 * next-run search); plain-English descriptions come from cronstrue, loaded lazily.
 * Kept from the original page: expression input (Enter evaluates, typing is debounced),
 * presets and macros, per-field generator rows (Every / Specific / Range / Step / Custom)
 * that stay in sync with the expression, optional seconds field, 24-hour descriptions,
 * per-field errors, next runs in any IANA zone with count and start time, Now, Copy
 * expression, Copy / Download runs, Reset, Clear, Ctrl/Cmd+Enter, and a 30 s refresh of
 * "from now" results. Nothing is persisted.
 */
import * as C from './core.js';
import { createGeneratorWorkspace } from '../../templates/generator.js';
import { h, whenIdle } from '../../ui/dom.js';
import { button, checkbox, field } from '../../ui/components.js';
import { copyText, downloadFile } from '../../ui/io.js';

const DEFAULT_EXPR = '*/15 * * * *';
/** @type {Record<string, { title: string, range: string, example: string }>} */
const FIELD_INFO = {
  second: { title: 'Second', range: '0\u201359', example: '0,30' },
  minute: { title: 'Minute', range: '0\u201359', example: '0,15,30,45' },
  hour: { title: 'Hour', range: '0\u201323', example: '9,17' },
  dom: { title: 'Day of month', range: '1\u201331', example: '1,15' },
  month: { title: 'Month', range: '1\u201312, JAN\u2013DEC', example: 'JAN,JUL' },
  dow: { title: 'Day of week', range: '0\u20137, SUN\u2013SAT', example: 'MON,WED,FRI' },
};
const MODES = [['every', 'Every'], ['specific', 'Specific'], ['range', 'Range'], ['step', 'Step'], ['custom', 'Custom']];
const PRESETS = [
  ['Common', [['* * * * *', 'Every minute'], ['*/5 * * * *', 'Every 5 minutes'], ['*/15 * * * *', 'Every 15 minutes'], ['0 * * * *', 'Every hour (on the hour)'],
    ['0 0 * * *', 'Daily at midnight'], ['0 9 * * 1-5', 'Weekdays at 09:00'], ['0 0 * * 0', 'Weekly on Sunday at 00:00'], ['0 0 1 * *', 'Monthly on the 1st at 00:00'],
    ['0 0 1 1 *', 'Yearly on 1 January at 00:00'], ['*/30 * * * * *', 'Every 30 seconds (6 fields)']]],
  ['Macros', ['@hourly', '@daily', '@midnight', '@weekly', '@monthly', '@yearly', '@annually'].map((m) => [m, m])],
];

/** @type {Promise<any> | null} */
let cronstrueLoad = null;
const loadCronstrue = () => (cronstrueLoad ||= import('../../../vendor/cronstrue.js').then((m) => m.default).catch((e) => { cronstrueLoad = null; throw e; }));

/** @param {number} n @param {string} w */
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

/** @param {number} ms */
function relative(ms) {
  let s = Math.max(0, Math.round(ms / 1000));
  const units = /** @type {[string, number][]} */ ([['y', 31536000], ['d', 86400], ['h', 3600], ['min', 60], ['s', 1]]);
  const out = [];
  for (const [u, n] of units) {
    if (s >= n || (u === 's' && !out.length)) {
      out.push(Math.floor(s / n) + ' ' + u);
      s %= n;
    }
    if (out.length === 2) break;
  }
  return '+' + out.join(' ');
}

/** @type {import('../../registry/types.js').ToolModule} */
export default {
  styles: [new URL('./tool.css', import.meta.url)],
  mount(ctx) {
    const signal = ctx.signal;
    const on = (/** @type {EventTarget} */ el, /** @type {string} */ type, /** @type {(e: any) => void} */ fn) => el.addEventListener(type, fn, { signal });
    /** @type {any[]} */
    const timers = [];
    ctx.onCleanup(() => timers.forEach((t) => { clearTimeout(t); clearInterval(t); }));
    /** @param {() => void} fn @param {number} ms */
    function debounce(fn, ms) {
      let t = /** @type {any} */ (0);
      ctx.onCleanup(() => clearTimeout(t));
      return () => { clearTimeout(t); t = setTimeout(fn, ms); };
    }

    const localZone = (() => {
      try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; }
    })();

    /* ---------------- Expression ---------------- */
    const exprInput = /** @type {HTMLInputElement} */ (h('input', { type: 'text', id: 'expr', class: 'input mono cron-expr', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', value: DEFAULT_EXPR, 'aria-describedby': 'description' }));
    const preset = /** @type {HTMLSelectElement} */ (h('select', { id: 'preset', class: 'select' },
      h('option', { value: '' }, 'Choose a preset\u2026'),
      PRESETS.map(([label, opts]) => h('optgroup', { label }, /** @type {string[][]} */ (opts).map(([v, t]) => h('option', { value: v }, t))))));
    const exprMeta = h('span', { class: 'meta', id: 'exprMeta' });
    const description = h('p', { id: 'description', class: 'cron-desc', 'aria-live': 'polite' });
    const errBox = h('ul', { id: 'errors', class: 'notice error cron-errors', hidden: true });
    const secondsBox = checkbox({ id: 'optSeconds', label: 'Seconds field', onChange: secondsChanged });
    const h24Box = checkbox({ id: 'opt24h', label: '24-hour descriptions', checked: true, onChange: () => { if (lastParsed && lastParsed.valid) renderDescription(lastParsed); } });
    const optSeconds = /** @type {HTMLInputElement} */ (secondsBox.querySelector('input'));
    const opt24h = /** @type {HTMLInputElement} */ (h24Box.querySelector('input'));
    const generator = h('div', { id: 'generator', class: 'cron-gen', role: 'group', 'aria-label': 'Expression fields' });

    /* ---------------- Runs ---------------- */
    const tz = /** @type {HTMLSelectElement} */ (h('select', { id: 'tz', class: 'select' }));
    const count = /** @type {HTMLSelectElement} */ (h('select', { id: 'count', class: 'select' },
      [5, 10, 20, 50].map((n) => h('option', { value: String(n), selected: n === 10 }, n + ' runs'))));
    const from = /** @type {HTMLInputElement} */ (h('input', { type: 'datetime-local', id: 'from', class: 'input', step: '1' }));
    const runsBody = h('tbody', { id: 'runs' });
    const runsNote = h('p', { id: 'runsNote', class: 'notice', hidden: true });

    const g = createGeneratorWorkspace(ctx, {
      settings: {
        title: 'Expression',
        actions: [button({ id: 'btnCopyExpr', label: 'Copy', icon: 'copy', size: 'sm', onClick: () => copy(exprInput.value.trim(), 'Expression') })],
        content: [
          h('div', { class: 'cron-bar' },
            field({ label: 'Cron expression (5 fields, or 6 with seconds first)', for: 'expr', id: 'exprField' }, exprInput),
            field({ label: 'Presets', for: 'preset' }, preset),
            h('div', { class: 'cron-buttons' },
              button({ id: 'btnReset', label: 'Reset', icon: 'rotate-ccw', title: 'Restore the default expression and options', onClick: reset }),
              button({ id: 'btnClear', label: 'Clear', icon: 'trash-2', variant: 'danger', onClick: clear }))),
          description,
          errBox,
          h('div', { class: 'cron-gen-head' }, h('h3', { id: 'genTitle' }, 'Generator'), secondsBox, h24Box),
          generator,
          h('p', { class: 'hint' }, 'Lists, ranges and steps can be combined in ', h('em', null, 'Custom'), ' (e.g. ', h('span', { class: 'mono' }, '1-5,10-20/5'),
            '). Names: JAN\u2013DEC, SUN\u2013SAT; 0 and 7 are Sunday. When both day fields are restricted, a day matches if ', h('em', null, 'either'), ' matches (standard cron).'),
        ],
      },
      result: {
        title: 'Next runs',
        actions: [
          button({ id: 'btnCopyRuns', label: 'Copy', icon: 'copy', size: 'sm', onClick: () => copy(runsText(), 'Run times') }),
          button({ id: 'btnDownloadRuns', label: 'Download', icon: 'download', size: 'sm', onClick: downloadRuns }),
        ],
        content: [
          h('div', { class: 'cron-bar' },
            field({ label: 'Time zone', for: 'tz', id: 'tzField' }, tz),
            field({ label: 'Show', for: 'count' }, count),
            field({ label: 'Starting from (in that zone)', for: 'from' }, from),
            h('div', { class: 'cron-buttons' }, button({ id: 'btnNow', label: 'Now', icon: 'clock', title: 'Start from the current time', onClick: () => { from.value = ''; evaluate(false); } }))),
          h('div', { class: 'cron-runs-wrap' },
            h('table', { class: 'kv cron-runs' },
              h('thead', null, h('tr', null, ['#', 'Date', 'Time', 'Zone', 'From start'].map((t) => h('th', { scope: 'col' }, t)))),
              runsBody)),
          runsNote,
          h('p', { class: 'hint' }, 'Daylight saving time (cronie behaviour): a job at a fixed time inside a skipped hour runs once when the clock jumps forward; during a repeated hour it runs once. Jobs with ',
            h('span', { class: 'mono' }, '*'), ' in the minute or hour field follow real elapsed time.'),
        ],
      },
    });
    /** @type {HTMLElement} */ (g.settings.querySelector('.panel-head h2')).after(exprMeta);
    g.resultMeta.id = 'runsMeta';
    const runsMeta = g.resultMeta;

    /* ---------------- Time zone list ---------------- */
    tz.append(h('option', { value: localZone }, 'Local (' + localZone + ')'));
    if (localZone !== 'UTC') tz.append(h('option', { value: 'UTC' }, 'UTC'));
    /** @type {string[]} */
    let zones;
    try { zones = /** @type {any} */ (Intl).supportedValuesOf('timeZone'); } catch (e) { zones = []; }
    if (zones.length) tz.append(h('optgroup', { label: 'All time zones' }, zones.map((z) => h('option', { value: z }, z.replace(/_/g, ' ')))));
    tz.value = localZone;

    /* ---------------- Generator rows ---------------- */
    /** @type {Record<string, { row: HTMLElement, mode: HTMLSelectElement, inputs: Record<string, HTMLInputElement>, parts: Record<string, HTMLElement> }>} */
    const rows = {};
    for (const name of C.FIELDS6) {
      const info = FIELD_INFO[name];
      /** @type {Record<string, HTMLInputElement>} */
      const inputs = {};
      /** @param {string} k @param {string} ph @param {string} aria @param {string} cls */
      const mk = (k, ph, aria, cls) => (inputs[k] = /** @type {HTMLInputElement} */ (h('input', {
        type: 'text', class: 'input mono ' + cls, spellcheck: 'false', autocomplete: 'off', placeholder: ph, 'aria-label': info.title + ' ' + aria, 'data-k': k,
      })));
      const hint = (/** @type {string} */ t) => h('span', { class: 'hint' }, t);
      const parts = {
        every: h('span', { class: 'cron-part hint', 'data-mode': 'every' }, 'every ' + info.title.toLowerCase() + ' (*)'),
        specific: h('span', { class: 'cron-part', 'data-mode': 'specific' }, mk('values', 'e.g. ' + info.example, 'values', 'wide')),
        range: h('span', { class: 'cron-part', 'data-mode': 'range' }, mk('from', 'from', 'range start', 'short'), hint('to'), mk('to', 'to', 'range end', 'short')),
        step: h('span', { class: 'cron-part', 'data-mode': 'step' }, hint('every'), mk('step', 'n', 'step', 'short'), hint('starting at'), mk('start', String(C.SPECS[name].min), 'start', 'short')),
        custom: h('span', { class: 'cron-part', 'data-mode': 'custom' }, mk('text', 'e.g. 1-5,10-20/5', 'custom field', 'wide')),
      };
      const mode = /** @type {HTMLSelectElement} */ (h('select', { id: 'mode-' + name, class: 'select', 'aria-label': info.title + ' mode' }, MODES.map(([v, t]) => h('option', { value: v }, t))));
      const row = h('div', { class: 'cron-row', 'data-field': name },
        h('label', { class: 'cron-label', for: 'mode-' + name }, h('span', null, info.title), h('span', { class: 'hint' }, info.range)),
        mode,
        h('div', { class: 'cron-inputs' }, ...Object.values(parts)));
      generator.append(row);
      rows[name] = { row, mode, inputs, parts };
      on(mode, 'change', () => { showMode(name); fromGenerator(); });
      Object.values(inputs).forEach((i) => on(i, 'input', fromGenerator));
    }

    /** @param {string} name */
    function showMode(name) {
      const r = rows[name];
      Object.keys(r.parts).forEach((m) => { r.parts[m].hidden = m !== r.mode.value; });
    }

    /** @param {string} name */
    function readRow(name) {
      const r = rows[name];
      const i = r.inputs;
      return C.buildField({ mode: r.mode.value, values: i.values.value, from: i.from.value, to: i.to.value, step: i.step.value, start: i.start.value, text: i.text.value });
    }

    /** @param {string} name @param {string} text */
    function writeRow(name, text) {
      const r = rows[name];
      const m = C.analyzeField(text);
      r.mode.value = m.mode;
      const i = r.inputs;
      i.values.value = m.mode === 'specific' ? m.values : '';
      i.from.value = m.mode === 'range' ? m.from : '';
      i.to.value = m.mode === 'range' ? m.to : '';
      i.step.value = m.mode === 'step' ? m.step : '';
      i.start.value = m.mode === 'step' ? m.start : '';
      i.text.value = m.mode === 'custom' ? m.text : text;
      showMode(name);
    }

    /** @param {boolean} v */
    function setSecondsVisible(v) {
      optSeconds.checked = v;
      rows.second.row.hidden = !v;
    }

    function fromGenerator() {
      const names = optSeconds.checked ? C.FIELDS6 : C.FIELDS5;
      exprInput.value = names.map(readRow).join(' ');
      evaluate(false);
    }

    /** @param {any} parsed */
    function reflect(parsed) {
      const names = parsed.hasSeconds ? C.FIELDS6 : C.FIELDS5;
      if (!parsed.fieldTexts.minute) return; // wrong field count: leave the generator as it is
      setSecondsVisible(parsed.hasSeconds);
      names.forEach((n) => writeRow(n, parsed.fieldTexts[n]));
      if (!parsed.hasSeconds) writeRow('second', '0');
    }

    function secondsChanged() {
      const v = optSeconds.checked;
      rows.second.row.hidden = !v;
      if (v && !rows.second.inputs.values.value && rows.second.mode.value !== 'every') writeRow('second', '0');
      fromGenerator();
    }

    /* ---------------- Rendering ---------------- */
    /** @type {{ t: number, date: string, time: string, weekday: string, zone: string, offset: string }[]} */
    let lastRuns = [];
    /** @type {any} */
    let lastParsed = null;
    /** @type {string | null} */
    let lastText = null;
    let descSeq = 0;

    /** @param {string} zone */
    function startInstant(zone) {
      const v = from.value;
      if (!v) return { t: Date.now(), explicit: false };
      const m = /^(\d{4,})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(v);
      if (!m) return { t: Date.now(), explicit: false };
      return { t: C.zonedToInstant(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0), zone), explicit: true };
    }

    /** @param {string} [note] */
    function clearRuns(note) {
      lastRuns = [];
      runsBody.replaceChildren();
      runsMeta.textContent = '';
      runsNote.hidden = !note;
      runsNote.textContent = note || '';
    }

    /** @param {any} parsed */
    function renderRuns(parsed) {
      const zone = tz.value;
      const n = parseInt(count.value, 10) || 10;
      const start = startInstant(zone);
      let res;
      try {
        res = C.nextRuns(parsed, { after: start.t - (start.explicit ? 1 : 0), count: n, timeZone: zone });
      } catch (e) {
        clearRuns(/** @type {Error} */ (e).message);
        return null;
      }
      lastRuns = res.runs.map((/** @type {number} */ t) => Object.assign({ t }, C.formatInZone(t, zone)));
      runsBody.replaceChildren(...lastRuns.map((r, i) => h('tr', null,
        h('td', null, String(i + 1)),
        h('td', { class: 'mono' }, r.date + ' ' + r.weekday),
        h('td', { class: 'mono' }, r.time),
        h('td', { class: 'nowrap' }, r.zone, h('span', { class: 'cron-off' }, ' (UTC' + r.offset + ')')),
        h('td', null, relative(r.t - start.t)))));
      runsMeta.textContent = lastRuns.length ? plural(lastRuns.length, 'run') + ' \u00b7 ' + zone : '';
      if (!res.runs.length) {
        clearRuns('This expression never runs: no matching date exists within the next ' + C.SEARCH_YEARS + ' years (for example 30 February).');
      } else if (!res.complete) {
        runsNote.hidden = false;
        runsNote.textContent = 'Only ' + plural(res.runs.length, 'run') + ' found within the next ' + C.SEARCH_YEARS + ' years.';
      } else {
        runsNote.hidden = true;
      }
      return res;
    }

    /** @param {any} parsed */
    async function renderDescription(parsed) {
      const seq = ++descSeq;
      try {
        const cronstrue = await loadCronstrue();
        if (seq !== descSeq) return;
        description.textContent = cronstrue.toString(parsed.expanded, {
          use24HourTimeFormat: opt24h.checked, verbose: false, throwExceptionOnParseError: true,
        }) + (parsed.macro ? ' (' + parsed.macro + ')' : '');
        description.classList.remove('muted');
      } catch (e) {
        if (seq !== descSeq) return;
        const err = /** @type {any} */ (e);
        description.textContent = 'Description unavailable: ' + (err && err.message ? err.message : String(err));
        description.classList.add('muted');
      }
    }

    /** @param {any} parsed */
    function markFieldErrors(parsed) {
      C.FIELDS6.forEach((n) => {
        const bad = parsed.errors.some((/** @type {any} */ e) => e.field === n);
        rows[n].row.classList.toggle('invalid', bad);
        rows[n].mode.classList.toggle('invalid', bad);
        Object.values(rows[n].inputs).forEach((i) => i.classList.toggle('invalid', bad));
      });
    }

    /** @param {boolean} reflectToGenerator */
    function evaluate(reflectToGenerator) {
      const text = exprInput.value;
      const parsed = /** @type {any} */ (C.parse(text));
      lastParsed = parsed;
      lastText = text;
      if (reflectToGenerator) reflect(parsed);
      markFieldErrors(parsed);
      errBox.replaceChildren();
      const invalid = !parsed.valid && text.trim() !== '';
      exprInput.classList.toggle('invalid', invalid);
      if (invalid) exprInput.setAttribute('aria-invalid', 'true'); else exprInput.removeAttribute('aria-invalid');
      exprMeta.textContent = parsed.valid ? (parsed.hasSeconds ? '6 fields (with seconds)' : '5 fields') + (parsed.macro ? ' \u00b7 macro' : '') : '';
      if (!parsed.valid) {
        descSeq++;
        description.textContent = '';
        clearRuns();
        if (!text.trim()) {
          errBox.hidden = true;
          ctx.status('error', 'Expression is empty. Type an expression or choose a preset.');
          return;
        }
        errBox.append(...parsed.errors.map((/** @type {any} */ e) => h('li', null, e.message)));
        errBox.hidden = false;
        ctx.status('error', 'Invalid expression: ' + plural(parsed.errors.length, 'problem') + ' \u2014 ' + parsed.errors[0].message);
        return;
      }
      errBox.hidden = true;
      renderDescription(parsed);
      const res = renderRuns(parsed);
      if (!res) ctx.status('error', runsNote.textContent || 'Could not compute the next runs.');
      else if (!res.runs.length) ctx.status('error', 'Valid syntax, but this expression never runs');
      else ctx.status('ok', 'Valid expression \u00b7 next run ' + lastRuns[0].date + ' ' + lastRuns[0].time + ' ' + lastRuns[0].zone);
    }

    function runsText() {
      if (!lastRuns.length) return '';
      const head = '# ' + exprInput.value.trim() + '\n# ' + description.textContent + '\n# Time zone: ' + tz.value + '\n';
      return head + lastRuns.map((r) => r.date + ' ' + r.time + ' ' + r.weekday + ' ' + r.zone + ' (UTC' + r.offset + ')  ' + new Date(r.t).toISOString()).join('\n') + '\n';
    }

    /** @param {string} text @param {string} what */
    async function copy(text, what) {
      if (!text) { ctx.status('error', 'Nothing to copy yet'); return; }
      if (await copyText(text)) ctx.status('ok', what + ' copied to clipboard');
      else ctx.status('error', 'Copy failed. Select the text and press Ctrl+C.');
    }

    function downloadRuns() {
      const text = runsText();
      if (!text) { ctx.status('error', 'Nothing to download yet'); return; }
      downloadFile(text, 'cron-next-runs.txt', 'text/plain');
      ctx.status('ok', 'Downloaded cron-next-runs.txt');
    }

    function clear() {
      exprInput.value = '';
      evaluate(false);
      ctx.status('', 'Cleared. Type an expression or choose a preset.');
      exprInput.focus();
    }

    function reset() {
      exprInput.value = DEFAULT_EXPR;
      tz.value = localZone;
      count.value = '10';
      from.value = '';
      opt24h.checked = true;
      evaluate(true);
      ctx.status('ok', 'Reset to ' + DEFAULT_EXPR + ' and default options');
    }

    /* ---------------- Events ---------------- */
    // Skip if Enter (or a generator edit) already evaluated this exact text.
    on(exprInput, 'input', debounce(() => { if (!lastParsed || exprInput.value !== lastText) evaluate(true); }, 150));
    on(exprInput, 'keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); evaluate(true); } });
    on(preset, 'change', () => {
      const v = preset.value;
      if (!v) return;
      exprInput.value = v;
      preset.value = '';
      evaluate(true);
    });
    [tz, count, from].forEach((el) => on(el, 'change', () => evaluate(false)));
    on(from, 'input', debounce(() => evaluate(false), 200));
    ctx.onPrimaryShortcut(() => evaluate(true));
    // Keep "from now" results current.
    timers.push(setInterval(() => {
      if (!from.value && lastParsed && lastParsed.valid && !document.hidden) renderRuns(lastParsed);
    }, 30000));
    whenIdle(() => { loadCronstrue().catch(() => {}); });

    writeRow('second', '0');
    setSecondsVisible(false);
    evaluate(true);
  },
};
