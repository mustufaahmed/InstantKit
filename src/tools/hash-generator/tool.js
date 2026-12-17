// @ts-check
/**
 * Hash Generator — UI. Logic lives in ./core.js (portable MD5 and SHA-256; crypto.subtle is
 * used for SHA-256 only when present, so plain-http pages work too).
 * Kept from the original page: live hashing as you type (debounced), explicit Hash,
 * hex / Base64 output, uppercase hex, file hashing of any type (Choose file or drop) with
 * progress and Cancel, "Hash text instead", compare with an expected hash, per-hash Copy,
 * Download of BSD-style checksum lines, Reset, Clear, Ctrl/Cmd+Enter, the MD5 warning.
 * Text over 1 MB (UTF-8) and all files are hashed in a Web Worker. Nothing is persisted.
 */
import { format as formatDigest, compare as compareDigest, utf8, hashPayload } from './core.js';
import { createGeneratorWorkspace } from '../../templates/generator.js';
import { h, whenIdle } from '../../ui/dom.js';
import { button, checkbox, field, notice, progress as progressBar, select } from '../../ui/components.js';
import { createEditor, textMeta, sizeLabel } from '../../ui/editor.js';
import { copyText, downloadFile, onFileDrop, readClipboard } from '../../ui/io.js';
import { createWorker, CancelledError, TimeoutError } from '../../ui/workers.js';

const WORKER_THRESHOLD = 1024 * 1024; // text above 1 MB (UTF-8) is hashed off the main thread
const TEXT_TIMEOUT = 60000;

/** @param {string} text */
function textMetaBytes(text) {
  if (!text) return '';
  return textMeta(text) + ' \u00b7 ' + sizeLabel(new TextEncoder().encode(text).length, 'bytes') + ' UTF-8';
}

/** @type {import('../../registry/types.js').ToolModule} */
export default {
  styles: [new URL('./tool.css', import.meta.url)],
  mount(ctx) {
    const signal = ctx.signal;
    /** @type {'text' | 'file'} */
    let mode = 'text';
    /** @type {File | null} */
    let file = null;
    /** @type {{ MD5: Uint8Array, 'SHA-256': Uint8Array } | null} */
    let digests = null;
    let sourceLabel = '';
    let job = 0; // increases for every request; stale results are dropped
    let inflight = false; // a worker call is running
    let mainCancel = 0;

    /* ---------------- Worker (main-thread fallback) ---------------- */
    const worker = createWorker(() => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), {
      fallback: (payload, onProgress) => runMain(payload, onProgress),
    });
    ctx.onCleanup(() => worker.dispose());
    whenIdle(() => worker.warm());

    /** @param {any} payload @param {(p: number) => void} [onProgress] */
    function runMain(payload, onProgress) {
      const token = ++mainCancel;
      return hashPayload(payload, onProgress, () => token !== mainCancel);
    }

    function cancelPending() {
      mainCancel++;
      if (inflight) { inflight = false; worker.cancel(); }
    }

    /**
     * @param {{ text: string } | { blob: File }} payload
     * @param {boolean} useWorker
     * @param {number} timeout
     * @param {(p: number) => void} [onProgress]
     */
    async function compute(payload, useWorker, timeout, onProgress) {
      cancelPending();
      if (!useWorker) return runMain(payload, onProgress);
      inflight = true;
      try {
        return await worker.call(payload, { timeout, onProgress });
      } finally {
        inflight = false;
      }
    }

    /* ---------------- Input panel ---------------- */
    const inputMeta = h('span', { class: 'meta', id: 'inputMeta' });
    const inputHost = h('div', { id: 'inputEditor' });
    const fileInput = /** @type {HTMLInputElement} */ (h('input', { type: 'file', id: 'fileInput', hidden: true, tabindex: '-1', 'aria-hidden': 'true' }));
    const btnPaste = button({ id: 'btnPaste', label: 'Paste', icon: 'clipboard-paste', size: 'sm', onClick: paste });
    const btnUpload = button({ id: 'btnUpload', label: 'Choose file', icon: 'upload', size: 'sm', title: 'Hash a file of any type (it is read locally, never uploaded)', onClick: () => fileInput.click() });
    const fileName = h('strong', { id: 'fileName', class: 'mono' });
    const fileInfo = h('p', { class: 'hint', id: 'fileInfo' });
    const prog = progressBar({ id: 'progress', label: 'Hashing progress' });
    prog.el.hidden = true;
    const btnCancel = button({ id: 'btnCancel', label: 'Cancel', icon: 'x', onClick: cancelFile });
    btnCancel.hidden = true;
    const fileBox = h('div', { id: 'fileBox', class: 'hash-file-box', hidden: true },
      h('p', { class: 'file-name' }, h('span', { class: 'label' }, 'File:'), ' ', fileName),
      fileInfo,
      prog.el,
      h('div', { class: 'hash-buttons' }, button({ id: 'btnBackToText', label: 'Hash text instead', icon: 'type', onClick: backToText }), btnCancel));

    const optFormat = select({ id: 'optFormat', label: 'Output format', value: 'hex', onChange: render, options: [{ value: 'hex', label: 'Hexadecimal' }, { value: 'base64', label: 'Base64' }] });
    const upperBox = checkbox({ id: 'optUpper', label: 'Uppercase hex', onChange: render });
    const liveBox = checkbox({ id: 'optLive', label: 'Update as I type', checked: true, onChange: (on) => { if (on) hashText(false); } });
    const optUpper = /** @type {HTMLInputElement} */ (upperBox.querySelector('input'));
    const optLive = /** @type {HTMLInputElement} */ (liveBox.querySelector('input'));

    /* ---------------- Result panel ---------------- */
    const outMd5 = h('span', { class: 'mono', id: 'outMd5' });
    const outSha = h('span', { class: 'mono', id: 'outSha' });
    const expected = /** @type {HTMLInputElement} */ (h('input', { type: 'text', id: 'expected', class: 'input mono', spellcheck: 'false', autocomplete: 'off', placeholder: 'Paste a published checksum to verify' }));
    const cmpResult = h('p', { id: 'cmpResult', class: 'hash-cmp', 'aria-live': 'polite' });

    const g = createGeneratorWorkspace(ctx, {
      settings: {
        id: 'input',
        title: 'Input',
        actions: [btnPaste, btnUpload, fileInput],
        content: [
          inputHost,
          fileBox,
          h('p', { class: 'hint' }, 'Text is hashed as UTF-8 bytes \u00b7 drop a file on this panel to hash its bytes'),
          h('div', { class: 'hash-options' },
            field({ label: 'Output format', for: 'optFormat' }, optFormat),
            h('div', { class: 'field' }, h('span', { class: 'label' }, 'Display'), h('div', { class: 'hash-buttons' }, upperBox, liveBox))),
          h('div', { class: 'hash-buttons' },
            button({ id: 'btnHash', label: 'Hash', icon: 'hash', variant: 'primary', title: 'Hash (Ctrl/\u2318+Enter)', onClick: hashNow }),
            button({ id: 'btnReset', label: 'Reset', icon: 'rotate-ccw', title: 'Restore default options', onClick: reset }),
            button({ id: 'btnClear', label: 'Clear', icon: 'trash-2', variant: 'danger', onClick: clear })),
        ],
      },
      result: {
        title: 'Hashes',
        actions: [button({ id: 'btnDownload', label: 'Download', icon: 'download', size: 'sm', title: 'Download both hashes as a text file', onClick: download })],
        content: [
          notice('warn', h('span', null, h('strong', null, 'MD5 is broken for security purposes'), ' (collisions are practical). Use it only for checksums, never for passwords, signatures or integrity against tampering. SHA-1 is not offered for the same reason. Use SHA-256 for anything security-related.'), { id: 'md5Warning' }),
          h('table', { class: 'kv hash-table' }, h('tbody', null,
            h('tr', null,
              h('th', { scope: 'row' }, 'MD5 ', h('span', { class: 'badge warn', title: 'Not collision resistant: not suitable for cryptographic security' }, 'insecure')),
              h('td', null, h('div', { class: 'copy-row' }, outMd5, button({ id: 'btnCopyMd5', label: 'Copy', icon: 'copy', size: 'sm', onClick: () => copyHash(outMd5, 'MD5') })))),
            h('tr', null,
              h('th', { scope: 'row' }, 'SHA-256'),
              h('td', null, h('div', { class: 'copy-row' }, outSha, button({ id: 'btnCopySha', label: 'Copy', icon: 'copy', size: 'sm', onClick: () => copyHash(outSha, 'SHA-256') })))))),
          h('div', { class: 'hash-compare', role: 'group', 'aria-labelledby': 'cmpTitle' },
            h('h3', { id: 'cmpTitle' }, 'Compare with expected hash'),
            field({ label: 'Expected MD5 or SHA-256 (hex or Base64)', for: 'expected' }, expected),
            cmpResult),
        ],
      },
    });

    // The meta sits next to the panel title, like the original page.
    /** @type {HTMLElement} */ (g.settings.querySelector('.panel-head h2')).after(inputMeta);

    const input = createEditor(inputHost, {
      label: 'Text to hash',
      placeholder: 'Type or paste text to hash (UTF-8)\u2026\n\nOr drop a file here / use "Choose file" to hash any file\'s bytes.',
      signal,
      onInput: () => {
        inputMeta.textContent = textMetaBytes(input.value);
        if (optLive.checked) liveHash();
      },
    });

    /* ---------------- Rendering ---------------- */
    /** @param {Uint8Array} bytes */
    const fmt = (bytes) => formatDigest(bytes, optFormat.value, optUpper.checked);

    function render() {
      optUpper.disabled = optFormat.value === 'base64';
      if (!digests) {
        outMd5.textContent = '';
        outSha.textContent = '';
        g.resultMeta.textContent = '';
      } else {
        outMd5.textContent = fmt(digests.MD5);
        outSha.textContent = fmt(digests['SHA-256']);
        g.resultMeta.textContent = sourceLabel;
      }
      compare();
    }

    function compare() {
      const exp = expected.value.trim();
      cmpResult.replaceChildren();
      cmpResult.className = 'hash-cmp';
      expected.classList.remove('invalid');
      expected.removeAttribute('aria-invalid');
      if (!exp) return;
      if (!digests) { cmpResult.textContent = 'Hash some text or a file first, then the result is compared here.'; cmpResult.className = 'hash-cmp hint'; return; }
      const match = compareDigest(exp, digests);
      cmpResult.append(h('span', { class: 'badge ' + (match ? 'ok' : 'error') }, match ? 'Match' : 'No match'), ' ',
        match ? 'The expected value equals the ' + match + ' hash.' : 'The expected value differs from both the MD5 and the SHA-256 hash.');
      expected.classList.toggle('invalid', !match);
      if (!match) expected.setAttribute('aria-invalid', 'true');
    }

    /** @param {{ md5: Uint8Array, sha256: Uint8Array }} r @param {string} label */
    function setResult(r, label) {
      digests = { MD5: r.md5, 'SHA-256': r.sha256 };
      sourceLabel = label;
      render();
    }

    function clearResult() {
      digests = null;
      sourceLabel = '';
      render();
    }

    /* ---------------- Text ---------------- */
    /** @param {boolean} explicit */
    async function hashText(explicit) {
      if (mode !== 'text') return;
      const text = input.value;
      if (!text) {
        cancelPending();
        job++;
        clearResult();
        if (explicit) ctx.status('error', 'Input is empty. Type or paste text, or choose a file to hash.');
        else ctx.status('', 'Ready');
        return;
      }
      const my = ++job;
      const large = text.length * 3 > WORKER_THRESHOLD && utf8(text).length > WORKER_THRESHOLD;
      if (large) ctx.status('busy', 'Hashing ' + sizeLabel(text.length) + ' in the background\u2026');
      try {
        const t0 = performance.now();
        const r = await compute({ text }, large, TEXT_TIMEOUT);
        if (my !== job || mode !== 'text') return;
        setResult(r, 'Text \u00b7 ' + r.bytes.toLocaleString('en-US') + ' bytes (UTF-8)');
        const ms = Math.round(performance.now() - t0);
        ctx.status('ok', 'Hashed ' + r.bytes.toLocaleString('en-US') + ' bytes of UTF-8 text' + (ms > 20 ? ' in ' + ms + ' ms' : ''));
      } catch (e) {
        if (my !== job || isCancel(e)) return;
        ctx.status('error', e instanceof TimeoutError
          ? 'Hashing took longer than ' + TEXT_TIMEOUT / 1000 + ' s and was stopped. Try a smaller input.'
          : 'Hashing failed: ' + /** @type {Error} */ (e).message);
      }
    }

    /** @param {unknown} e */
    const isCancel = (e) => e instanceof CancelledError || /** @type {Error} */ (e).message === 'cancelled';

    let liveTimer = /** @type {any} */ (0);
    function liveHash() {
      clearTimeout(liveTimer);
      liveTimer = setTimeout(() => hashText(false), 250);
    }
    ctx.onCleanup(() => clearTimeout(liveTimer));

    /* ---------------- Files ---------------- */
    /** @param {boolean} on */
    function showFileMode(on) {
      mode = on ? 'file' : 'text';
      fileBox.hidden = !on;
      inputHost.style.display = on ? 'none' : '';
      btnPaste.disabled = on;
      if (!on) {
        file = null;
        inputMeta.textContent = textMetaBytes(input.value);
        input.relayout();
      }
    }

    function hideProgress() {
      prog.el.hidden = true;
      btnCancel.hidden = true;
    }

    /** @param {File} f */
    async function hashFile(f) {
      file = f;
      showFileMode(true);
      const name = f.name || 'file';
      fileName.textContent = f.name || '(unnamed file)';
      fileInfo.textContent = f.size.toLocaleString('en-US') + ' bytes (' + sizeLabel(f.size, 'bytes') + ')' + (f.type ? ' \u00b7 ' + f.type : '');
      inputMeta.textContent = sizeLabel(f.size, 'bytes');
      clearResult();
      prog.set(0);
      prog.el.hidden = false;
      btnCancel.hidden = false;
      const my = ++job;
      ctx.status('busy', 'Hashing ' + name + '\u2026');
      const t0 = performance.now();
      const timeout = 60000 + Math.ceil(f.size / 1048576) * 1000;
      try {
        const r = await compute({ blob: f }, true, timeout, (p) => {
          if (my !== job) return;
          prog.set(p);
          ctx.status('busy', 'Hashing ' + name + '\u2026 ' + Math.floor(p * 100) + '%');
        });
        if (my !== job) return;
        setResult(r, 'File \u00b7 ' + (f.name || 'unnamed') + ' \u00b7 ' + r.bytes.toLocaleString('en-US') + ' bytes');
        const ms = Math.round(performance.now() - t0);
        ctx.status('ok', 'Hashed ' + name + ' (' + sizeLabel(f.size, 'bytes') + ')' + (ms > 20 ? ' in ' + (ms / 1000).toFixed(ms < 10000 ? 2 : 0) + ' s' : ''));
      } catch (e) {
        if (my !== job) return;
        if (isCancel(e)) ctx.status('', 'Hashing cancelled');
        else if (e instanceof TimeoutError) ctx.status('error', 'Hashing ' + name + ' took longer than ' + Math.round(timeout / 1000) + ' s and was stopped. Try a smaller file.');
        else ctx.status('error', 'Could not hash ' + name + ': ' + /** @type {Error} */ (e).message);
      } finally {
        if (my === job) hideProgress();
      }
    }

    function cancelFile() {
      cancelPending();
      job++;
      hideProgress();
      ctx.status('', 'Hashing cancelled');
    }

    function backToText() {
      cancelPending();
      job++;
      hideProgress();
      showFileMode(false);
      clearResult();
      hashText(false);
      input.focus();
    }

    /* ---------------- Controls ---------------- */
    async function paste() {
      try {
        const text = await readClipboard();
        if (!text) { ctx.status('error', 'Clipboard is empty'); return; }
        input.set(text);
        inputMeta.textContent = textMetaBytes(text);
        ctx.status('', 'Pasted from clipboard');
        if (optLive.checked) hashText(false);
      } catch (e) {
        input.focus();
        ctx.status('', 'Clipboard access was blocked. Click in the input and press Ctrl+V (\u2318V on Mac).');
      }
    }

    function hashNow() {
      if (mode === 'file' && file) hashFile(file);
      else hashText(true);
    }

    /** @param {HTMLElement} el @param {string} name */
    async function copyHash(el, name) {
      const text = el.textContent || '';
      if (!text) { ctx.status('error', 'Nothing to copy yet'); return; }
      if (await copyText(text)) ctx.status('ok', name + ' hash copied to clipboard');
      else ctx.status('error', 'Copy failed. Select the hash and press Ctrl+C.');
    }

    function download() {
      if (!digests) { ctx.status('error', 'Nothing to download yet'); return; }
      const name = mode === 'file' && file ? file.name || 'file' : 'text';
      // BSD-style checksum lines, e.g. "SHA256 (file.zip) = ..."
      const text = 'MD5 (' + name + ') = ' + fmt(digests.MD5) + '\nSHA256 (' + name + ') = ' + fmt(digests['SHA-256']) + '\n';
      const filename = (mode === 'file' ? name : 'text') + '.hashes.txt';
      downloadFile(text, filename, 'text/plain');
      ctx.status('ok', 'Downloaded ' + filename);
    }

    function reset() {
      optFormat.value = 'hex';
      optUpper.checked = false;
      optLive.checked = true;
      render();
      ctx.status('', 'Options reset to defaults');
    }

    function clear() {
      cancelPending();
      job++;
      hideProgress();
      showFileMode(false);
      input.set('');
      inputMeta.textContent = '';
      expected.value = '';
      clearResult();
      ctx.status('', 'Ready');
      input.focus();
    }

    fileInput.addEventListener('change', () => {
      const f = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (f) hashFile(f);
    }, { signal });
    onFileDrop(g.settings, (files) => hashFile(files[0]), signal);
    expected.addEventListener('input', compare, { signal });
    ctx.onPrimaryShortcut(hashNow);

    render();
  },
};
