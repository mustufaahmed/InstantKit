// @ts-check
/**
 * JWT Decoder — UI. Decoding lives in ./core.js.
 * Decoding is NOT signature verification; the page says so permanently. Tokens are never
 * stored or sent anywhere: they live only in the editor and are decoded locally.
 * Original behaviour kept: live decoding as you type, Paste, Upload (+ drag-and-drop), Sample,
 * Clear, token details with expiry status (refreshed every 15 s), header / payload / signature
 * with their own Copy and Download, Ctrl/Cmd+Enter (decode now).
 */
import { decode, clean, timeClaims, status as tokenStatus, relative, utcString, JwtError } from './core.js';
import { createIoWorkspace, standardActions } from '../../templates/io.js';
import { createEditor, countLines, textMeta } from '../../ui/editor.js';
import { button, notice } from '../../ui/components.js';
import { h, escapeHtml } from '../../ui/dom.js';
import { copyText, downloadFile } from '../../ui/io.js';
import { highlightJSON } from '../../ui/highlight.js';

// The well-known example token from jwt.io (HS256, secret "your-256-bit-secret").
const SAMPLE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
const SEG_CLASS = ['k', 's', 'b', 'n', 'k'];
const STATE_BADGE = { expired: 'error', notyet: 'warn', active: 'ok', noexp: 'warn' };

/** Colour the token's segments (header / payload / signature) like jwt.io. @param {string} text */
function highlightToken(text) {
  let out = '';
  let seg = 0;
  let last = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i === text.length || text[i] === '.') {
      if (i > last) out += '<span class="' + SEG_CLASS[seg % SEG_CLASS.length] + '">' + escapeHtml(text.slice(last, i)) + '</span>';
      if (i < text.length) out += '<span class="p">.</span>';
      seg++;
      last = i + 1;
    }
  }
  return out;
}

/** @type {import('../../registry/types.js').ToolModule} */
export default {
  styles: [new URL('./tool.css', import.meta.url)],
  mount(ctx) {
    /** @type {ReturnType<typeof decode> | null} */
    let current = null;
    /** @type {any} */
    let timer = 0;
    /** @type {ReturnType<typeof createIoWorkspace>} */
    let ws;
    const std = standardActions(ctx, () => ws);
    const ACCEPT = 'text/*,.txt,.jwt';

    /** @param {string} text @param {string} what */
    async function copy(text, what) {
      if (!text) { ctx.status('error', 'Nothing to copy yet'); return; }
      if (await copyText(text)) ctx.status('ok', what + ' copied to clipboard');
      else ctx.status('error', 'Copy failed. Select the text and press Ctrl+C.');
    }
    /** @param {string} text @param {string} filename */
    function download(text, filename) {
      if (!text) { ctx.status('error', 'Nothing to download yet'); return; }
      downloadFile(text, filename, 'application/json');
      ctx.status('ok', 'Downloaded ' + filename);
    }

    /* ---------- output: token details, header, payload, signature ---------- */
    const badge = h('span', { id: 'badge' });
    const messages = h('div', { id: 'messages', class: 'jwt-messages' });
    const claimsBody = h('tbody');
    const claimsHint = h('p', { class: 'hint', id: 'claimsHint' }, 'Paste a token; it is decoded as you type.');
    const headerMeta = h('span', { class: 'meta', id: 'headerMeta' });
    const payloadMeta = h('span', { class: 'meta', id: 'payloadMeta' });
    const headerHost = h('div', { id: 'headerEditor' });
    const payloadHost = h('div', { id: 'payloadEditor' });
    const signature = h('div', { class: 'mono jwt-sig', id: 'signature' });

    /** @param {string} title @param {string} id @param {Node | null} meta @param {Node[]} actions @param {Node} content */
    const sub = (title, id, meta, actions, content) => h('section', { class: 'jwt-sub', 'aria-labelledby': id },
      h('div', { class: 'jwt-sub-head' }, h('h3', { id }, title), meta, h('div', { class: 'actions' }, ...actions)), content);

    const payloadText = () => (current && !current.payload ? '' : payloadOut.text);
    const body = h('div', { class: 'panel-body jwt-body' },
      messages,
      h('table', { class: 'kv', id: 'claims', 'aria-label': 'Token details' }, claimsBody),
      claimsHint,
      h('div', { class: 'jwt-split' },
        sub('Header', 'headerTitle', headerMeta, [
          button({ label: 'Copy', id: 'btnCopyHeader', icon: 'copy', size: 'sm', onClick: () => copy(headerOut.text, 'Header JSON') }),
          button({ label: 'Download', id: 'btnDownloadHeader', icon: 'download', size: 'sm', onClick: () => download(headerOut.text, 'jwt-header.json') }),
        ], headerHost),
        sub('Payload', 'payloadTitle', payloadMeta, [
          button({ label: 'Copy', id: 'btnCopyPayload', icon: 'copy', size: 'sm', onClick: () => copy(payloadText(), 'Payload JSON') }),
          button({ label: 'Download', id: 'btnDownloadPayload', icon: 'download', size: 'sm', onClick: () => download(payloadText(), 'jwt-payload.json') }),
        ], payloadHost)),
      sub('Signature', 'sigTitle', h('span', { class: 'meta' }, 'base64url, shown as-is (not verified)'), [
        button({ label: 'Copy', id: 'btnCopySig', icon: 'copy', size: 'sm', onClick: () => copy(current && current.signature ? current.signature : '', 'Signature') }),
      ], signature));

    const warning = notice('warn', h('span', null, h('strong', null, 'Signature is NOT verified.'),
      ' Decoding does not prove the token is authentic: anyone can create a token with any content. Verify signatures on your server with the issuer\u2019s key.'));
    warning.classList.add('jwt-notice');
    warning.setAttribute('role', 'note');

    ws = createIoWorkspace(ctx, {
      input: {
        title: 'Encoded token',
        label: 'Encoded JWT',
        placeholder: 'Paste a JWT here (header.payload.signature)\u2026',
        accept: ACCEPT,
        highlight: highlightToken,
        before: warning,
        onInput: () => decodeSoon(),
      },
      output: { title: 'Token details', copy: false, download: null, headActions: [badge], body },
      toolbar: [
        { label: 'Input', items: [std.paste(), std.upload(ACCEPT),
          { type: 'button', id: 'btnSample', label: 'Sample', icon: 'file-code', title: 'Load the example token from jwt.io', onClick: () => { ws.setInput(SAMPLE); runDecode(); } }] },
        { label: 'Reset', items: [std.clear(() => { clearTimeout(timer); reset(); })] },
      ],
    });
    const input = /** @type {import('../../ui/editor.js').Editor} */ (ws.input);

    const headerOut = outEditor(headerHost, headerMeta, 'Decoded header', 'Decoded header JSON');
    const payloadOut = outEditor(payloadHost, payloadMeta, 'Decoded payload', 'Decoded payload JSON (claims)');

    /** @param {HTMLElement} host @param {HTMLElement} meta @param {string} label @param {string} placeholder */
    function outEditor(host, meta, label, placeholder) {
      const ed = createEditor(host, { label, placeholder, readOnly: true, signal: ctx.signal });
      return {
        get text() { return ed.value; },
        /** @param {string} text @param {((t: string) => string) | null} [hl] */
        set(text, hl = null) { ed.set(text, hl); meta.textContent = textMeta(text); },
        clear() { ed.set('', null); meta.textContent = ''; },
      };
    }

    /** @param {'error' | 'warn'} kind @param {string} text */
    function addNotice(kind, text) {
      messages.append(h('div', { class: 'notice ' + kind, role: kind === 'error' ? 'alert' : null }, text));
    }

    /** @param {string} [kind] @param {string} [label] */
    function setBadge(kind, label) {
      badge.textContent = label || '';
      badge.className = label ? 'badge ' + kind : '';
    }

    /** @param {string} label @param {(td: HTMLTableCellElement) => void} render */
    function row(label, render) {
      const td = h('td');
      render(td);
      claimsBody.append(h('tr', null, h('th', { scope: 'row' }, label), td));
    }

    /** @param {string} label @param {unknown} value */
    function textRow(label, value) {
      if (value === undefined) return;
      row(label, (td) => {
        td.className = 'mono';
        td.textContent = typeof value === 'string' ? value : JSON.stringify(value);
      });
    }

    function renderClaims() {
      claimsBody.textContent = '';
      if (!current) { claimsHint.hidden = false; setBadge(); return; }
      claimsHint.hidden = true;
      const cur = current;
      const hd = cur.header;
      const p = cur.payload;
      const now = Date.now();
      row('Type', (td) => { td.textContent = cur.kind === 'JWE' ? 'JWE (encrypted, 5 segments)' : 'JWS (signed, 3 segments)'; });
      if (cur.kind === 'JWS') {
        const st = tokenStatus(p, now);
        const kind = STATE_BADGE[/** @type {keyof typeof STATE_BADGE} */ (st.state)];
        setBadge(kind, st.label);
        row('Status', (td) => {
          td.append(h('span', { class: 'badge ' + kind }, st.label), h('span', { class: 'rel' }, '  at ' + new Date(now).toLocaleString() + ' (your clock)'));
        });
      } else {
        setBadge('warn', 'Encrypted');
      }
      textRow('Algorithm (alg)', hd.alg === undefined ? '(missing)' : hd.alg);
      if (hd.enc !== undefined) textRow('Encryption (enc)', hd.enc);
      textRow('Token type (typ)', hd.typ);
      textRow('Content type (cty)', hd.cty);
      textRow('Key ID (kid)', hd.kid);
      if (!p) return;
      textRow('Issuer (iss)', p.iss);
      textRow('Subject (sub)', p.sub);
      textRow('Audience (aud)', Array.isArray(p.aud) ? p.aud.join(', ') : p.aud);
      textRow('JWT ID (jti)', p.jti);
      timeClaims(p).forEach((c) => {
        row(c.label, (td) => {
          if (c.error) {
            td.textContent = JSON.stringify(c.value) + ' \u2014 ' + c.error;
            td.className = 'claim-error';
            return;
          }
          const ms = /** @type {number} */ (c.ms);
          td.append(
            h('span', { class: 'mono' }, utcString(ms)),
            h('span', { class: 'rel' }, ' \u00b7 ' + relative(ms, now)),
            h('span', { class: 'sub' }, 'Local: ' + new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'long' }) + ' \u00b7 raw: ' + c.value),
            ...(c.note ? [h('span', { class: 'sub claim-note' }, c.note)] : []),
          );
        });
      });
    }

    /** @param {string | null | undefined} sig */
    function setSignature(sig) {
      if (sig === null || sig === undefined) { signature.textContent = ''; signature.className = 'mono jwt-sig'; return; }
      signature.textContent = sig || '(empty: the token is unsigned)';
      signature.className = 'mono jwt-sig' + (sig ? '' : ' empty');
    }

    function reset() {
      current = null;
      messages.textContent = '';
      headerOut.clear();
      payloadOut.clear();
      setSignature(null);
      renderClaims();
    }

    function runDecode() {
      clearTimeout(timer);
      const raw = input.value;
      reset();
      if (!raw.trim()) {
        input.clearError();
        ctx.status('', 'Ready');
        return;
      }
      try {
        current = decode(raw);
      } catch (e) {
        if (!(e instanceof JwtError)) throw e;
        addNotice('error', e.message);
        const part = e.partial || {};
        if (part.headerText !== undefined) headerOut.set(JSON.stringify(part.header, null, 2), highlightJSON);
        if (part.payloadText !== undefined && part.payload) payloadOut.set(JSON.stringify(part.payload, null, 2), highlightJSON);
        else if (part.text !== undefined) (part.header ? payloadOut : headerOut).set(part.text);
        ctx.status('error', 'Cannot decode: ' + e.message);
        if (typeof e.pos === 'number') {
          const pos = raw.indexOf(clean(raw)) + e.pos;
          input.markError(countLines(raw.slice(0, pos)), pos);
        } else input.clearError();
        return;
      }
      const cur = current;
      input.clearError();
      headerOut.set(JSON.stringify(cur.header, null, 2), highlightJSON);
      if (cur.payload) payloadOut.set(JSON.stringify(cur.payload, null, 2), highlightJSON);
      else payloadOut.set('(encrypted: the payload of a JWE cannot be read without the recipient\u2019s private key)');
      setSignature(cur.kind === 'JWS' ? cur.signature : null);
      if (cur.kind === 'JWE') signature.textContent = '(a JWE has no signature segment; it has an authentication tag)';
      cur.warnings.forEach((w) => addNotice('warn', w));
      renderClaims();
      const n = cur.warnings.length;
      ctx.status('ok', cur.kind === 'JWE'
        ? 'Decoded the JWE header; the payload is encrypted'
        : 'Decoded ' + (cur.header.alg ? cur.header.alg + ' ' : '') + 'token' + (n ? ' with ' + n + ' warning' + (n === 1 ? '' : 's') : '') + ' \u2014 signature not verified');
    }

    function decodeSoon() {
      clearTimeout(timer);
      timer = setTimeout(runDecode, 120);
    }

    // Keep "Expired / Active" and relative times current while the page is open.
    const refresh = setInterval(() => { if (current && !document.hidden) renderClaims(); }, 15000);
    ctx.onCleanup(() => { clearInterval(refresh); clearTimeout(timer); });

    ctx.onPrimaryShortcut(() => {
      if (!input.value.trim()) ctx.status('error', 'Input is empty. Paste a JWT first.');
      else runDecode();
    });
    renderClaims();
  },
};
