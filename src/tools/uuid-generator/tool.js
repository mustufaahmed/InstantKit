// @ts-check
/**
 * UUID Generator — UI. Logic lives in ./core.js (RFC 9562 v4 / v7, inspection).
 * Kept from the original page: version (v4 / v7), count 1–10 000, Uppercase / Hyphens /
 * Braces display options (re-render the same values), Generate → Regenerate, Reset, Clear,
 * Copy, Download (uuids-v<version>.txt), Ctrl/Cmd+Enter, Enter in the count field, the
 * validate / inspect panel, and one v4 UUID generated on load.
 * Randomness: crypto.randomUUID when available, otherwise crypto.getRandomValues (also on
 * plain http pages, where randomUUID is missing). Nothing is persisted.
 */
import { generate as generateUuids, formatUuid, inspect as inspectUuid, MAX_COUNT } from './core.js';
import { createGeneratorWorkspace } from '../../templates/generator.js';
import { h } from '../../ui/dom.js';
import { button, field, select, checkbox } from '../../ui/components.js';
import { createEditor } from '../../ui/editor.js';
import { copyText, downloadFile } from '../../ui/io.js';
import { setPreview } from './preview.js';

const COUNT_ERROR = 'Enter a whole number of UUIDs from 1 to 10,000.';

/** @type {import('../../registry/types.js').ToolModule} */
export default {
  styles: [new URL('./tool.css', import.meta.url)],
  mount(ctx) {
    const signal = ctx.signal;
    /** @type {string[]} lowercase hyphenated values; display options are applied on top */
    let canonical = [];
    let fullText = '';
    let generatedVersion = 4;

    const version = select({ id: 'optVersion', label: 'Version', value: '4', options: [
      { value: '4', label: 'v4 \u2014 random' },
      { value: '7', label: 'v7 \u2014 time-ordered (Unix ms)' },
    ] });
    const count = /** @type {HTMLInputElement} */ (h('input', { type: 'number', id: 'optCount', class: 'input count', min: '1', max: String(MAX_COUNT), step: '1', value: '1', inputmode: 'numeric' }));
    const upper = checkbox({ id: 'optUpper', label: 'Uppercase', onChange: formatChanged });
    const hyphens = checkbox({ id: 'optHyphens', label: 'Hyphens', checked: true, onChange: formatChanged });
    const braces = checkbox({ id: 'optBraces', label: 'Braces { }', onChange: formatChanged });
    const $upper = /** @type {HTMLInputElement} */ (upper.querySelector('input'));
    const $hyphens = /** @type {HTMLInputElement} */ (hyphens.querySelector('input'));
    const $braces = /** @type {HTMLInputElement} */ (braces.querySelector('input'));

    const btnGenerate = button({ id: 'btnGenerate', label: 'Generate', variant: 'primary', title: 'Generate (Ctrl/\u2318+Enter)', onClick: generate });
    const btnReset = button({ id: 'btnReset', label: 'Reset', icon: 'rotate-ccw', title: 'Restore default options', onClick: reset });
    const btnClear = button({ id: 'btnClear', label: 'Clear', icon: 'trash-2', variant: 'danger', onClick: clear });

    /* ---- Validate / inspect ---- */
    const inspectInput = /** @type {HTMLInputElement} */ (h('input', { type: 'text', id: 'inspectInput', class: 'input mono', spellcheck: 'false', autocomplete: 'off', placeholder: 'e.g. 017f22e2-79b0-7cc3-98c4-dc0c0c07398f' }));
    const cell = (/** @type {string} */ id, mono = false) => h('td', { id, class: mono ? 'mono' : null });
    const row = (/** @type {string} */ name, /** @type {string} */ label, /** @type {HTMLElement} */ td) => h('tr', { dataset: name ? { row: name } : null }, h('th', { scope: 'row' }, label), td);
    const inValid = cell('inValid');
    const inCanonical = cell('inCanonical', true);
    const inVersion = cell('inVersion');
    const inVariant = cell('inVariant');
    const inTime = cell('inTime', true);
    const inspectTable = h('table', { class: 'kv', id: 'inspectTable', hidden: true }, h('tbody', null,
      row('', 'Result', inValid), row('canonical', 'Canonical', inCanonical), row('version', 'Version', inVersion),
      row('variant', 'Variant', inVariant), row('time', 'Embedded time', inTime)));

    const outputHost = h('div', { id: 'outputEditor' });
    const g = createGeneratorWorkspace(ctx, {
      settings: {
        title: 'Options',
        content: [
          h('p', { class: 'hint' }, 'RFC 9562 \u00b7 cryptographically secure random numbers'),
          field({ label: 'Version', for: 'optVersion' }, version),
          field({ label: 'How many (1\u201310 000)', for: 'optCount' }, count),
          h('div', { class: 'field' }, h('span', { class: 'label' }, 'Format'), h('div', { class: 'uuid-checks' }, upper, hyphens, braces)),
          h('div', { class: 'uuid-actions' }, btnGenerate, btnReset, btnClear),
          h('div', { class: 'uuid-inspect', role: 'group', 'aria-labelledby': 'inspectTitle' },
            h('h3', { id: 'inspectTitle' }, 'Validate / inspect a UUID'),
            field({ label: 'UUID (with or without hyphens, braces or urn:uuid:)', for: 'inspectInput' }, inspectInput),
            inspectTable),
        ],
      },
      result: {
        title: 'UUIDs',
        id: 'output',
        flush: true,
        actions: [
          button({ id: 'btnCopy', label: 'Copy', icon: 'copy', size: 'sm', onClick: copy }),
          button({ id: 'btnDownload', label: 'Download', icon: 'download', size: 'sm', onClick: download }),
        ],
        content: [outputHost],
      },
    });
    const output = createEditor(outputHost, { label: 'Generated UUIDs', placeholder: 'Generated UUIDs appear here, one per line', readOnly: true, signal });

    function render() {
      const o = { uppercase: $upper.checked, hyphens: $hyphens.checked, braces: $braces.checked };
      fullText = canonical.map((u) => formatUuid(u, o)).join('\n');
      setPreview(output, g.resultMeta, fullText);
    }

    function formatChanged() {
      if (canonical.length) { render(); ctx.status('', 'Format updated'); }
    }

    function readCount() {
      const raw = count.value.trim();
      const n = Number(raw);
      const ok = raw !== '' && /^\d+$/.test(raw) && n >= 1 && n <= MAX_COUNT;
      count.classList.toggle('invalid', !ok);
      count.setAttribute('aria-invalid', String(!ok));
      return ok ? n : null;
    }

    function generate() {
      const n = readCount();
      if (n === null) {
        ctx.status('error', COUNT_ERROR);
        count.focus();
        return;
      }
      const v = Number(version.value);
      try {
        const t0 = performance.now();
        canonical = generateUuids(n, { version: v });
        generatedVersion = v;
        render();
        btnGenerate.textContent = 'Regenerate';
        const ms = performance.now() - t0;
        ctx.status('ok', 'Generated ' + n.toLocaleString('en-US') + ' UUID' + (n === 1 ? '' : 's') + ' (v' + v + ')' + (ms >= 1 ? ' in ' + Math.round(ms) + ' ms' : ''));
      } catch (e) {
        ctx.status('error', /** @type {Error} */ (e).message);
      }
    }

    async function copy() {
      if (!fullText) { ctx.status('error', 'Nothing to copy yet'); return; }
      const what = canonical.length === 1 ? 'UUID' : canonical.length.toLocaleString('en-US') + ' UUIDs';
      if (await copyText(fullText)) ctx.status('ok', what + ' copied to clipboard');
      else ctx.status('error', 'Copy failed. Select the UUIDs and press Ctrl+C.');
    }

    function download() {
      if (!fullText) { ctx.status('error', 'Nothing to download yet'); return; }
      const name = 'uuids-v' + generatedVersion + '.txt';
      downloadFile(fullText + '\n', name, 'text/plain');
      ctx.status('ok', 'Downloaded ' + name);
    }

    function reset() {
      version.value = '4';
      count.value = '1';
      readCount();
      $upper.checked = false;
      $hyphens.checked = true;
      $braces.checked = false;
      if (canonical.length) render();
      ctx.status('', 'Options reset to defaults');
    }

    function clear() {
      canonical = [];
      fullText = '';
      setPreview(output, g.resultMeta, '');
      btnGenerate.textContent = 'Generate';
      inspectInput.value = '';
      inspect();
      ctx.status('', 'Ready');
    }

    /* ---- Validate / inspect ---- */
    /** @param {number} ms */
    function fmtTime(ms) {
      const d = new Date(ms);
      if (Number.isNaN(d.getTime())) return 'Out of range';
      let local;
      try { local = d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' }); } catch (e) { local = d.toString(); }
      return d.toISOString() + '  (' + local + ' local, ' + ms + ' ms)';
    }

    function inspect() {
      const value = inspectInput.value;
      if (!value.trim()) {
        inspectTable.hidden = true;
        inspectInput.classList.remove('invalid');
        inspectInput.removeAttribute('aria-invalid');
        return;
      }
      const r = /** @type {any} */ (inspectUuid(value));
      inspectTable.hidden = false;
      inspectInput.classList.toggle('invalid', !r.valid);
      inspectInput.setAttribute('aria-invalid', String(!r.valid));
      inValid.replaceChildren(h('span', { class: 'badge ' + (r.valid ? 'ok' : 'error') }, r.valid ? 'Valid UUID' : 'Invalid'));
      if (!r.valid) inValid.append(' ' + r.error);
      /** @param {string} name @param {boolean} on */
      const show = (name, on) => { /** @type {HTMLElement} */ (inspectTable.querySelector('[data-row="' + name + '"]')).hidden = !on; };
      show('canonical', r.valid);
      show('version', r.valid);
      show('variant', r.valid);
      show('time', r.valid && r.timestampMs !== undefined);
      if (!r.valid) return;
      inCanonical.textContent = r.canonical;
      inVersion.textContent = r.version === null ? r.versionName : r.version + ' \u2014 ' + r.versionName;
      inVariant.textContent = r.variantName;
      if (r.timestampMs !== undefined) inTime.textContent = fmtTime(r.timestampMs);
    }

    count.addEventListener('input', () => {
      if (readCount() === null) ctx.status('error', COUNT_ERROR);
      else ctx.status('', 'Ready');
    }, { signal });
    count.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); generate(); } }, { signal });
    inspectInput.addEventListener('input', inspect, { signal });
    ctx.onPrimaryShortcut(generate);

    generate();
  },
};
