// @ts-check
/**
 * URL Encoder / Decoder — UI. Processing lives in ./core.js.
 * Original actions kept: Paste, Upload (+ drag-and-drop), Encode, Decode, Parse URL, Swap,
 * Mode (component / full / form) with its hint, Reset (options), Clear, Copy, Download
 * (parsed URL as JSON in Parse view), Ctrl/Cmd+Enter (repeats the last action).
 */
import { encode, decode, parse, UrlCodecError } from './core.js';
import { createIoWorkspace, standardActions } from '../../templates/io.js';
import { countLines, textMeta } from '../../ui/editor.js';
import { h } from '../../ui/dom.js';

/** @typedef {import('./core.js').Mode} Mode */

const HINTS = {
  component: 'encodeURIComponent: for a single query value or path segment. Encodes everything except A\u2013Z a\u2013z 0\u20139 - _ . ! ~ * \' ( ).',
  full: 'encodeURI: for a whole URL. Keeps ; / ? : @ & = + $ , # so the URL structure stays intact.',
  form: 'application/x-www-form-urlencoded (HTML forms, URLSearchParams): space becomes +.',
};

/** @type {import('../../registry/types.js').ToolModule} */
export default {
  styles: [new URL('./tool.css', import.meta.url)],
  mount(ctx) {
    /** @type {'encode' | 'decode' | 'parse'} */
    let lastAction = 'encode';
    /** @type {import('./core.js').ParsedUrl | null} */
    let parsed = null;
    /** @type {ReturnType<typeof createIoWorkspace>} */
    let ws;
    const std = standardActions(ctx, () => ws);
    const ACCEPT = 'text/*,.txt,.url';

    const modeHint = h('span', { class: 'hint url-mode-hint', id: 'modeHint' });
    const parseView = h('div', { id: 'parseView', class: 'panel-body url-parse', hidden: true });

    ws = createIoWorkspace(ctx, {
      input: {
        title: 'Input',
        label: 'Text or URL input',
        placeholder: 'Type or paste text to encode, or percent-encoded text to decode\u2026\n\nhttps://\u4f8b\u3048.jp/search?q=caf\u00e9 & cr\u00e8me&lang=\u65e5\u672c\u8a9e#top',
        accept: ACCEPT,
      },
      output: {
        title: 'Output',
        label: 'Result',
        before: parseView,
        download: () => (parsed
          ? { filename: 'url-parts.json', mime: 'application/json' }
          : { filename: lastAction === 'encode' ? 'encoded.txt' : 'decoded.txt', mime: 'text/plain' }),
      },
      toolbar: [
        { label: 'Input', items: [std.paste(), std.upload(ACCEPT)] },
        { label: 'Convert', items: [
          { type: 'button', id: 'btnEncode', label: 'Encode', icon: 'link', variant: 'primary', title: 'Encode (Ctrl/\u2318+Enter repeats the last action)', onClick: () => run('encode') },
          { type: 'button', id: 'btnDecode', label: 'Decode', icon: 'type', onClick: () => run('decode') },
          { type: 'button', id: 'btnParse', label: 'Parse URL', icon: 'list-tree', title: 'Split a full URL into its parts', onClick: () => run('parse') },
          { type: 'button', id: 'btnSwap', label: 'Swap', icon: 'arrow-up-down', title: 'Move the output into the input', onClick: swap },
        ] },
        { label: 'Mode', items: [
          { type: 'select', id: 'optMode', label: 'Mode', value: 'component', options: [
            { value: 'component', label: 'Component' }, { value: 'full', label: 'Full URL' }, { value: 'form', label: 'Form (+ for space)' },
          ], onChange: () => { showHint(); if (ws.output.text && lastAction !== 'parse') run(lastAction); } },
          { type: 'custom', el: modeHint },
        ] },
        { label: 'Reset', items: [
          { type: 'button', id: 'btnReset', label: 'Reset', icon: 'rotate-ccw', title: 'Restore default options', onClick: resetOptions },
          std.clear(() => showEditor()),
        ] },
      ],
    });
    const input = /** @type {import('../../ui/editor.js').Editor} */ (ws.input);
    const modeSel = /** @type {HTMLSelectElement} */ (ws.toolbar.get('optMode'));
    const outputHost = /** @type {HTMLElement} */ (ws.outputPanel.querySelector('#outputEditor'));

    const mode = () => /** @type {Mode} */ (modeSel.value);
    const modeName = () => modeSel.selectedOptions[0].textContent;
    function showHint() { modeHint.textContent = HINTS[mode()]; }

    function showEditor() {
      parseView.hidden = true;
      parseView.textContent = '';
      outputHost.classList.remove('is-hidden');
      parsed = null;
    }

    /** @param {string} text @param {number} pos */
    function markAt(text, pos) { input.markError(countLines(text.slice(0, pos)), pos); }

    /** @param {'encode' | 'decode' | 'parse'} action */
    function run(action) {
      if (action === 'parse') { parseUrl(); return; }
      const text = input.value;
      lastAction = action;
      showEditor();
      if (!text) {
        ws.output.clear();
        ctx.status('error', 'Input is empty. Type or paste some text first.');
        return;
      }
      try {
        if (action === 'encode') {
          ws.output.set(encode(text, mode()));
          ctx.status('ok', 'Encoded ' + text.length.toLocaleString() + ' characters (' + modeName() + ' mode)');
        } else {
          const out = decode(text, mode());
          ws.output.set(out);
          ctx.status('ok', out === text ? 'Nothing to decode: the input has no percent-escapes' + (mode() === 'form' ? ' or +' : '') : 'Decoded to ' + out.length.toLocaleString() + ' characters (' + modeName() + ' mode)');
        }
        input.clearError();
      } catch (e) {
        if (!(e instanceof UrlCodecError)) throw e;
        ws.output.clear();
        ctx.status('error', (action === 'encode' ? '' : 'Cannot decode: ') + e.message);
        if (typeof e.pos === 'number') markAt(text, e.pos);
      }
    }

    /** @param {string} value @param {string} [decodedNote] */
    function cell(value, decodedNote) {
      return h('td', { class: 'mono' + (value === '' ? ' empty' : '') }, value === '' ? '(empty)' : value,
        decodedNote ? h('div', { class: 'hint' }, 'Decoded: ' + decodedNote) : null);
    }

    /** @param {string} label @param {string} value @param {string} [decoded] */
    function kvRow(label, value, decoded) {
      return h('tr', null, h('th', { scope: 'row' }, label), cell(value, decoded !== undefined && decoded !== value ? decoded : ''));
    }

    function parseUrl() {
      const text = input.value.trim();
      lastAction = 'parse';
      if (!text) {
        showEditor();
        ws.output.clear();
        ctx.status('error', 'Input is empty. Paste a full URL such as https://example.com/path?x=1 to parse it.');
        return;
      }
      let p;
      try {
        p = parse(text);
      } catch (e) {
        if (!(e instanceof UrlCodecError)) throw e;
        showEditor();
        ws.output.clear();
        ctx.status('error', 'Cannot parse: ' + e.message);
        return;
      }
      input.clearError();
      ws.output.clear();
      parsed = p;
      const rows = [kvRow('Protocol', p.protocol)];
      if (p.username) rows.push(kvRow('Username', p.username));
      if (p.password) rows.push(kvRow('Password', p.password));
      rows.push(
        kvRow('Host', p.hostname),
        kvRow('Port', p.port || ''),
        kvRow('Origin', p.origin),
        kvRow('Path', p.pathname, p.pathDecoded),
        kvRow('Query', p.search),
        kvRow('Fragment', p.hash, p.hash ? p.hashDecoded : undefined),
        kvRow('Normalized URL', p.href),
      );
      parseView.replaceChildren(
        h('h3', null, 'Components'),
        h('table', { class: 'kv' }, h('tbody', null, rows)),
        h('h3', null, 'Query parameters (' + p.params.length + ')'),
        p.params.length
          ? h('table', { class: 'kv params' },
            h('thead', null, h('tr', null, ['#', 'Name', 'Value (decoded)'].map((x) => h('th', { scope: 'col' }, x)))),
            h('tbody', null, p.params.map((q, i) => h('tr', null,
              h('td', null, String(i + 1)), h('th', { scope: 'row' }, q.key === '' ? '(empty)' : q.key), cell(q.value)))))
          : h('p', { class: 'hint' }, 'This URL has no query string.'),
      );
      outputHost.classList.add('is-hidden');
      parseView.hidden = false;
      // Copy / Download give the parsed URL as JSON.
      ws.output.setText(JSON.stringify(Object.assign({}, p, { params: p.params.map((q) => [q.key, q.value]) }), null, 2));
      const n = p.params.length;
      ws.output.meta.textContent = n + ' parameter' + (n === 1 ? '' : 's');
      ctx.status('ok', 'Parsed ' + p.protocol.replace(/:$/, '').toUpperCase() + ' URL for host ' + (p.hostname || '(none)') + ' with ' + n + ' query parameter' + (n === 1 ? '' : 's'));
    }

    function swap() {
      if (!ws.output.text || parsed) { ctx.status('error', 'Nothing to swap yet'); return; }
      ws.setInput(ws.output.text);
      ws.inputMeta.textContent = textMeta(input.value);
      ws.output.clear();
      ctx.status('', 'Output moved to input');
    }

    function resetOptions() {
      modeSel.value = 'component';
      showHint();
      ctx.status('', 'Options reset to defaults');
    }

    showHint();
    ctx.onPrimaryShortcut(() => run(lastAction));
  },
};
