// @ts-check
/**
 * Unix Timestamp Converter — UI. Logic lives in ./core.js (exact BigInt arithmetic, IANA
 * zones via Intl, DST gap / overlap handling).
 * Kept from the original page: live current Unix time (s / ms) with Copy, "Use now", zone
 * search + selector used by both conversions, timestamp → date with unit auto-detection
 * (s / ms / µs / ns) and all representations with per-row Copy, Copy all / Download,
 * date → timestamp with DST notes, Convert buttons (explicit errors for empty input),
 * Enter and Ctrl/Cmd+Enter, Reset, Clear. Results update live as the inputs change.
 * Nothing is persisted.
 */
import * as T from './core.js';
import { createCalculatorWorkspace } from '../../templates/calculator.js';
import { h, whenIdle } from '../../ui/dom.js';
import { button, field, select } from '../../ui/components.js';
import { copyText, downloadFile } from '../../ui/io.js';

const TS_ROWS = [
  ['utcIso', 'UTC (ISO 8601)'], ['zoneLong', 'Selected zone', 'thZone'], ['zoneIso', 'ISO 8601 (zone)'], ['local', 'Local (browser)', 'thLocal'],
  ['rfc2822', 'RFC 2822'], ['relative', 'Relative'], ['dayOfWeek', 'Day of week'], ['seconds', 'Seconds'], ['milliseconds', 'Milliseconds'],
];
const DT_ROWS = [['seconds', 'Seconds'], ['milliseconds', 'Milliseconds'], ['utcIso', 'UTC (ISO 8601)'], ['zoneIso', 'ISO 8601 (zone)']];

/** @type {import('../../registry/types.js').ToolModule} */
export default {
  styles: [new URL('./tool.css', import.meta.url)],
  mount(ctx) {
    const signal = ctx.signal;
    const on = (/** @type {EventTarget} */ el, /** @type {string} */ type, /** @type {(e: any) => void} */ fn) => el.addEventListener(type, fn, { signal });
    const LOCAL = T.localZone();
    let zone = LOCAL;
    /** @type {{ ms: number, ns: bigint } | null} */
    let tsState = null; // last successful timestamp conversion

    /** @param {string} text @param {string} what */
    async function copy(text, what) {
      if (!text) { ctx.status('error', 'Nothing to copy yet'); return; }
      if (await copyText(text)) ctx.status('ok', what + ' copied to clipboard');
      else ctx.status('error', 'Copy failed. Select the text and press Ctrl+C.');
    }

    /** @param {string} id @param {string} label */
    const nowValue = (id, label, /** @type {() => string} */ get) => h('div', { class: 'field' }, h('span', { class: 'label' }, label),
      h('div', { class: 'copy-row' }, h('span', { class: 'mono ts-now-value', id }), button({ id: 'btnCopy' + id.slice(0, 1).toUpperCase() + id.slice(1), label: 'Copy', icon: 'copy', size: 'sm', onClick: () => copy(get(), 'Current Unix time (' + (id === 'nowSec' ? 's' : 'ms') + ')') })));

    /** @param {string} id @param {string[][]} rows */
    function kvTable(id, rows) {
      return h('table', { class: 'kv ts-table', id, hidden: true }, h('tbody', null, rows.map(([k, label, thId]) => h('tr', null,
        h('th', { scope: 'row', id: thId || null }, label),
        h('td', null, h('div', { class: 'copy-row' },
          h('span', { class: 'mono', 'data-k': k, 'aria-live': k === 'relative' ? 'off' : null }),
          button({ label: 'Copy', icon: 'copy', size: 'sm', title: 'Copy ' + label, onClick: (e) => {
            const tr = /** @type {HTMLElement} */ (/** @type {HTMLElement} */ (e.currentTarget).closest('tr'));
            copy(/** @type {HTMLElement} */ (tr.querySelector('[data-k]')).textContent || '', /** @type {HTMLElement} */ (tr.querySelector('th')).textContent || '');
          } })))))));
    }

    /* ---------------- Form ---------------- */
    const tzFilter = /** @type {HTMLInputElement} */ (h('input', { type: 'search', id: 'tzFilter', class: 'input', placeholder: 'e.g. Kolkata, New_York, +05:45', autocomplete: 'off', spellcheck: 'false' }));
    const tzSelect = /** @type {HTMLSelectElement} */ (h('select', { id: 'tzSelect', class: 'select' }));
    const tzMeta = h('span', { class: 'meta', id: 'tzMeta' });
    const tsInput = /** @type {HTMLInputElement} */ (h('input', { type: 'text', id: 'tsInput', class: 'input mono', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', placeholder: 'e.g. 1700000000 or 1700000000123' }));
    const tsUnit = select({ id: 'tsUnit', label: 'Unit', value: 'auto', options: [
      { value: 'auto', label: 'Auto-detect' }, { value: 's', label: 'Seconds' }, { value: 'ms', label: 'Milliseconds' },
      { value: 'us', label: 'Microseconds' }, { value: 'ns', label: 'Nanoseconds' },
    ] });
    const dtInput = /** @type {HTMLInputElement} */ (h('input', { type: 'datetime-local', id: 'dtInput', class: 'input', step: '1' }));
    const dtZoneName = h('span', { id: 'dtZoneName' }, 'the selected zone');
    const nowSec = nowValue('nowSec', 'Seconds', () => String(Math.floor(Date.now() / 1000)));
    const nowMs = nowValue('nowMs', 'Milliseconds', () => String(Date.now()));

    /* ---------------- Results ---------------- */
    const tsHint = h('p', { class: 'hint', id: 'tsHint' });
    const tsError = h('p', { class: 'notice error', id: 'tsError', hidden: true });
    const tsTable = kvTable('tsTable', TS_ROWS);
    const dtError = h('p', { class: 'notice error', id: 'dtError', hidden: true });
    const dtNote = h('p', { class: 'notice warn', id: 'dtNote', hidden: true });
    const dtTable = kvTable('dtTable', DT_ROWS);

    createCalculatorWorkspace(ctx, {
      form: {
        title: 'Convert',
        content: [
          h('section', { class: 'ts-section', 'aria-labelledby': 'nowTitle' },
            h('div', { class: 'ts-head' }, h('h3', { id: 'nowTitle' }, 'Current Unix time'), h('span', { class: 'meta' }, 'live')),
            h('div', { class: 'ts-bar' }, nowSec, nowMs),
            h('div', { class: 'ts-buttons' },
              button({ id: 'btnNow', label: 'Use now', icon: 'clock', variant: 'primary', title: 'Fill both converters with the current time', onClick: useNow }),
              button({ id: 'btnReset', label: 'Reset', icon: 'rotate-ccw', title: 'Restore default options', onClick: reset }),
              button({ id: 'btnClear', label: 'Clear', icon: 'trash-2', variant: 'danger', onClick: clear }))),
          h('section', { class: 'ts-section', 'aria-labelledby': 'tzTitle' },
            h('div', { class: 'ts-head' }, h('h3', { id: 'tzTitle' }, 'Time zone'), tzMeta),
            h('div', { class: 'ts-bar' },
              field({ label: 'Search', for: 'tzFilter', id: 'tzFilterField' }, tzFilter),
              field({ label: 'Zone used for both conversions', for: 'tzSelect', id: 'tzSelectField' }, tzSelect))),
          h('section', { class: 'ts-section', 'aria-labelledby': 'tsInTitle' },
            h('div', { class: 'ts-head' }, h('h3', { id: 'tsInTitle' }, 'Timestamp \u2192 date')),
            h('div', { class: 'ts-bar' },
              field({ label: 'Unix timestamp', for: 'tsInput', id: 'tsInputField' }, tsInput),
              field({ label: 'Unit', for: 'tsUnit' }, tsUnit),
              button({ id: 'btnTsConvert', label: 'Convert', title: 'Convert (Ctrl/\u2318+Enter)', onClick: () => convertTs(true) }))),
          h('section', { class: 'ts-section', 'aria-labelledby': 'dtInTitle' },
            h('div', { class: 'ts-head' }, h('h3', { id: 'dtInTitle' }, 'Date \u2192 timestamp')),
            h('div', { class: 'ts-bar' },
              h('div', { class: 'field', id: 'dtInputField' }, h('label', { for: 'dtInput' }, 'Date and time in ', dtZoneName), dtInput),
              button({ id: 'btnDtConvert', label: 'Convert', onClick: () => convertDate(true) }))),
        ],
      },
      result: {
        title: 'Results',
        content: [
          h('section', { class: 'ts-section', 'aria-labelledby': 'tsTitle' },
            h('div', { class: 'ts-head' }, h('h3', { id: 'tsTitle' }, 'Timestamp \u2192 date'),
              h('div', { class: 'ts-buttons' },
                button({ id: 'btnCopyTs', label: 'Copy', icon: 'copy', size: 'sm', title: 'Copy all rows', onClick: () => copy(tsState ? tableText(tsTable) : '', 'All rows') }),
                button({ id: 'btnDownloadTs', label: 'Download', icon: 'download', size: 'sm', title: 'Download all rows as text', onClick: downloadTs }))),
            tsHint, tsError, tsTable),
          h('section', { class: 'ts-section', 'aria-labelledby': 'dtTitle' },
            h('div', { class: 'ts-head' }, h('h3', { id: 'dtTitle' }, 'Date \u2192 timestamp')),
            dtError, dtNote, dtTable),
        ],
      },
    });
    const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (ctx.root.querySelector('#' + id));

    /* ---------------- Time zone selector ---------------- */
    const zones = T.listZones();
    const nowForLabels = Date.now();
    /** @type {Map<string, string>} */
    const zoneLabels = new Map();
    /** @param {string} z @param {boolean} withOffset */
    const zoneLabel = (z, withOffset) => {
      let off = '';
      if (withOffset) { try { off = ' (UTC' + T.formatOffset(T.offsetAt(nowForLabels, z)) + ')'; } catch (e) { off = ''; } }
      const tag = z === 'UTC' ? ' \u2014 Coordinated Universal Time' : z === LOCAL ? ' \u2014 your browser' : '';
      return z.replace(/_/g, ' ') + off + tag;
    };
    // Offsets need one Intl.DateTimeFormat per zone (~430 zones): computing them all before the
    // first render blocked a throttled phone for ~1.5 s. UTC and the local zone get theirs now;
    // the rest are filled in during idle time, a batch at a time.
    for (const z of zones) zoneLabels.set(z, zoneLabel(z, z === 'UTC' || z === LOCAL));
    let labelIndex = 0;
    /** @param {IdleDeadline} [deadline] */
    const labelBatch = (deadline) => {
      if (ctx.signal.aborted) return;
      // Work only while the browser is idle (no long tasks); without a deadline, 10 at a time.
      // (A timed-out idle callback has no time left: do a few anyway so labels always complete.)
      const end = Math.min(zones.length, labelIndex + (deadline && deadline.didTimeout ? 5 : 10));
      const hasTime = () => (deadline && !deadline.didTimeout && typeof deadline.timeRemaining === 'function' ? deadline.timeRemaining() > 3 : labelIndex < end);
      const options = new Map([...tzSelect.options].map((o) => [o.value, o]));
      for (; labelIndex < zones.length && hasTime(); labelIndex++) {
        const z = zones[labelIndex];
        const text = zoneLabel(z, true);
        zoneLabels.set(z, text);
        const opt = options.get(z);
        if (opt) opt.text = text;
      }
      if (labelIndex < zones.length) whenIdle(labelBatch);
    };
    whenIdle(labelBatch);

    /** @param {string} filter */
    function fillZones(filter) {
      const q = (filter || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const list = q ? zones.filter((/** @type {string} */ z) => /** @type {string} */ (zoneLabels.get(z)).toLowerCase().includes(q) || z.toLowerCase().includes(q.replace(/ /g, '_'))) : zones;
      tzSelect.replaceChildren();
      if (!list.length) {
        const o = new Option('No zone matches "' + filter.trim() + '"', '');
        o.disabled = true;
        tzSelect.add(o);
        tzSelect.value = '';
        return false;
      }
      tzSelect.append(...list.map((/** @type {string} */ z) => new Option(zoneLabels.get(z), z)));
      if (list.includes(zone)) tzSelect.value = zone;
      else setZone(list[0]);
      return true;
    }

    /** @param {string} z */
    function setZone(z) {
      zone = z;
      if (tzSelect.value !== z) tzSelect.value = z;
      const off = T.formatOffset(T.offsetAt(Date.now(), z));
      const abbr = T.zoneAbbr(Date.now(), z);
      tzMeta.textContent = z + ' \u00b7 now UTC' + off + (abbr ? ' (' + abbr + ')' : '');
      $('thZone').textContent = z === 'UTC' ? 'UTC' : z.replace(/_/g, ' ');
      dtZoneName.textContent = z;
      if (tsState) renderTs();
      if (dtInput.value) convertDate(false);
    }

    /* ---------------- Helpers ---------------- */
    /** @param {HTMLElement} table @param {Record<string, string>} data */
    function fillTable(table, data) {
      table.querySelectorAll('[data-k]').forEach((el) => { el.textContent = data[/** @type {string} */ (el.getAttribute('data-k'))] || ''; });
      table.hidden = false;
    }

    /** @param {HTMLElement} el @param {string} [msg] */
    function showError(el, msg) {
      el.textContent = msg || '';
      el.hidden = !msg;
    }

    /** @param {HTMLElement} table */
    function tableText(table) {
      return Array.from(table.querySelectorAll('tr')).map((tr) => /** @type {HTMLElement} */ (tr.querySelector('th')).textContent + ': ' + /** @type {HTMLElement} */ (tr.querySelector('[data-k]')).textContent).join('\n');
    }

    /** @param {HTMLInputElement} el @param {boolean} bad */
    function markInvalid(el, bad) {
      el.classList.toggle('invalid', bad);
      if (bad) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
    }

    /* ---------------- Timestamp -> date ---------------- */
    function renderTs() {
      if (!tsState) return;
      const d = T.describe(tsState.ms, zone, Date.now(), tsState.ns);
      fillTable(tsTable, d);
      $('thLocal').textContent = 'Local (' + LOCAL + ')';
    }

    /** @param {boolean} explicit */
    function convertTs(explicit) {
      const raw = tsInput.value;
      if (!raw.trim()) {
        tsState = null;
        tsTable.hidden = true;
        tsHint.textContent = '';
        showError(tsError, '');
        markInvalid(tsInput, false);
        if (explicit) ctx.status('error', 'Input is empty. Enter a Unix timestamp, e.g. 1700000000.');
        return;
      }
      try {
        const p = T.parseTimestamp(raw, tsUnit.value);
        tsState = { ms: p.ms, ns: p.ns };
        renderTs();
        markInvalid(tsInput, false);
        showError(tsError, '');
        let hint = p.detected
          ? 'Auto-detected ' + p.unitName + ' (' + p.digits + (p.digits === 1 ? ' digit' : ' digits') + ' before the decimal point; \u226411 = s, 12\u201314 = ms, 15\u201317 = \u00b5s, \u226518 = ns).'
          : 'Interpreted as ' + p.unitName + '.';
        if (p.truncated) hint += ' Digits below 1 nanosecond were ignored.';
        if (p.ns % 1000000n !== 0n) hint += ' Dates show whole milliseconds (rounded down); Seconds/Milliseconds rows keep the exact value.';
        tsHint.textContent = hint;
        ctx.status('ok', 'Converted ' + p.unitName + ' to ' + new Date(p.ms).toISOString());
      } catch (e) {
        if (!(e instanceof T.TimestampError)) throw e;
        tsState = null;
        tsTable.hidden = true;
        tsHint.textContent = '';
        showError(tsError, e.message);
        markInvalid(tsInput, true);
        ctx.status('error', e.message);
      }
    }

    function downloadTs() {
      if (!tsState) { ctx.status('error', 'Nothing to download yet'); return; }
      downloadFile('Input: ' + tsInput.value.trim() + '\nTime zone: ' + zone + '\n' + tableText(tsTable) + '\n', 'timestamp.txt', 'text/plain');
      ctx.status('ok', 'Downloaded timestamp.txt');
    }

    /* ---------------- Date -> timestamp ---------------- */
    /** @param {{ hour: number, minute: number, second: number }} f */
    const hm = (f) => String(f.hour).padStart(2, '0') + ':' + String(f.minute).padStart(2, '0') + ':' + String(f.second).padStart(2, '0');

    /** @param {boolean} explicit */
    function convertDate(explicit) {
      const raw = dtInput.value;
      dtNote.hidden = true;
      if (!raw) {
        dtTable.hidden = true;
        // An incomplete datetime-local reports badInput while its value is still empty.
        const partial = !!(dtInput.validity && dtInput.validity.badInput);
        showError(dtError, partial ? 'The date or time is incomplete. Fill in every part (year, month, day, hours, minutes, seconds).' : '');
        markInvalid(dtInput, partial);
        if (explicit) ctx.status('error', partial ? 'The date or time is incomplete.' : 'Input is empty. Choose a date and time first.');
        return;
      }
      try {
        const f = T.parseLocalDateTime(raw);
        const r = /** @type {any} */ (T.zonedToUtc(f, zone));
        const ns = BigInt(r.ms) * 1000000n;
        fillTable(dtTable, {
          seconds: T.nsToDecimal(ns, 1000000000n),
          milliseconds: String(r.ms),
          utcIso: new Date(r.ms).toISOString(),
          zoneIso: T.isoInZone(r.ms, zone),
        });
        markInvalid(dtInput, false);
        showError(dtError, '');
        if (r.kind === 'gap') {
          dtNote.textContent = hm(f) + ' does not exist on ' + raw.slice(0, 10) + ' in ' + zone + ': clocks jumped forward ' + T.durationLabel(Math.abs(r.shiftMs)) +
            ' (daylight saving change). It was shifted forward by ' + T.durationLabel(Math.abs(r.shiftMs)) + ' to ' + hm(r.wall) + ' (UTC' + T.formatOffset(r.offset) + ').';
          dtNote.hidden = false;
        } else if (r.kind === 'ambiguous') {
          dtNote.textContent = hm(f) + ' on ' + raw.slice(0, 10) + ' occurs twice in ' + zone + ' (clocks went back ' + T.durationLabel(r.later - r.ms) +
            '). Using the earlier occurrence, UTC' + T.formatOffset(r.offset) + '. The later one, UTC' + T.formatOffset(r.laterOffset) + ', is ' +
            T.nsToDecimal(BigInt(r.later) * 1000000n, 1000000000n) + ' s (' + r.later + ' ms).';
          dtNote.hidden = false;
        }
        ctx.status('ok', 'Converted ' + raw.replace('T', ' ') + ' ' + zone + ' to ' + T.nsToDecimal(ns, 1000000000n) + ' s' + (r.kind === 'ok' ? '' : r.kind === 'gap' ? ' (time shifted: DST gap)' : ' (ambiguous: earlier time used)'));
      } catch (e) {
        if (!(e instanceof T.TimestampError)) throw e;
        dtTable.hidden = true;
        showError(dtError, e.message);
        markInvalid(dtInput, true);
        ctx.status('error', e.message);
      }
    }

    /* ---------------- Now ---------------- */
    const relCell = /** @type {HTMLElement} */ (tsTable.querySelector('[data-k="relative"]'));
    function tick() {
      const now = Date.now();
      $('nowSec').textContent = String(Math.floor(now / 1000));
      $('nowMs').textContent = String(now);
      if (tsState && !tsTable.hidden) {
        const rel = T.relative(tsState.ms, now);
        if (relCell.textContent !== rel) relCell.textContent = rel;
      }
    }
    tick();
    const clock = setInterval(tick, 250);
    ctx.onCleanup(() => clearInterval(clock));

    function useNow() {
      const now = Date.now();
      const unit = tsUnit.value;
      tsInput.value = unit === 'ms' ? String(now) : unit === 'us' ? now + '000' : unit === 'ns' ? now + '000000' : String(Math.floor(now / 1000));
      convertTs(true);
      dtInput.value = T.toLocalInputValue(T.zonedFields(now, zone));
      convertDate(true);
      ctx.status('ok', 'Filled both converters with the current time');
    }

    /* ---------------- Reset / Clear / keyboard ---------------- */
    function reset() {
      tsUnit.value = 'auto';
      tzFilter.value = '';
      markInvalid(tzFilter, false);
      zone = LOCAL;
      fillZones('');
      setZone(LOCAL);
      convertTs(false);
      ctx.status('', 'Options reset to defaults (auto-detect, ' + LOCAL + ')');
    }

    function clear() {
      tsInput.value = '';
      dtInput.value = '';
      convertTs(false);
      convertDate(false);
      ctx.status('', 'Ready');
      tsInput.focus();
    }

    let tsTimer = /** @type {any} */ (0);
    ctx.onCleanup(() => clearTimeout(tsTimer));
    on(tsInput, 'input', () => { clearTimeout(tsTimer); tsTimer = setTimeout(() => convertTs(false), 150); });
    on(tsInput, 'keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); convertTs(true); } });
    on(tsUnit, 'change', () => convertTs(false));
    on(dtInput, 'input', () => convertDate(false));
    on(dtInput, 'change', () => convertDate(false));
    on(dtInput, 'keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); convertDate(true); } });
    on(tzFilter, 'input', () => markInvalid(tzFilter, !fillZones(tzFilter.value)));
    on(tzSelect, 'change', () => { if (tzSelect.value) setZone(tzSelect.value); });
    ctx.onPrimaryShortcut(() => {
      if (document.activeElement === dtInput) convertDate(true);
      else convertTs(true);
    });

    // Initial state: the browser's zone, current time in the timestamp field.
    fillZones('');
    setZone(zone);
    tsInput.value = String(Math.floor(Date.now() / 1000));
    convertTs(false);
    ctx.status('', 'Ready');
  },
};
