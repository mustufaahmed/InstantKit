// @ts-check
/**
 * Base64 Encoder / Decoder — UI. Processing lives in ./core.js.
 * Original actions kept: Paste, Upload (+ drag-and-drop), Encode, Decode, Swap, URL-safe,
 * Padding, Wrap at 76, Reset (options), Clear, Copy, Download, Ctrl/Cmd+Enter (repeats the last action).
 */
import { encode, decode, Base64Error } from './core.js';
import { createIoWorkspace, standardActions } from '../../templates/io.js';
import { countLines, textMeta } from '../../ui/editor.js';

/** @type {import('../../registry/types.js').ToolModule} */
export default {
  mount(ctx) {
    /** @type {'encode' | 'decode'} */
    let lastAction = 'encode';
    /** @type {ReturnType<typeof createIoWorkspace>} */
    let ws;
    const std = standardActions(ctx, () => ws);
    const ACCEPT = 'text/*,.txt,.b64';

    const rerun = () => { if (ws.output.text && lastAction === 'encode') run('encode'); };

    ws = createIoWorkspace(ctx, {
      input: {
        title: 'Input',
        label: 'Text or Base64 input',
        placeholder: 'Type or paste text to encode, or Base64 to decode\u2026\n\nHello, \u4e16\u754c \ud83d\udc4b',
        accept: ACCEPT,
      },
      output: {
        title: 'Output',
        label: 'Result',
        download: () => ({ filename: lastAction === 'encode' ? 'encoded.b64.txt' : 'decoded.txt', mime: 'text/plain' }),
      },
      toolbar: [
        { label: 'Input', items: [std.paste(), std.upload(ACCEPT)] },
        { label: 'Convert', items: [
          { type: 'button', id: 'btnEncode', label: 'Encode', icon: 'binary', variant: 'primary', title: 'Encode (Ctrl/\u2318+Enter repeats the last action)', onClick: () => run('encode') },
          { type: 'button', id: 'btnDecode', label: 'Decode', icon: 'type', onClick: () => run('decode') },
          { type: 'button', id: 'btnSwap', label: 'Swap', icon: 'arrow-up-down', title: 'Move the output into the input', onClick: swap },
        ] },
        { label: 'Options', items: [
          { type: 'checkbox', id: 'optUrlSafe', label: 'URL-safe (Base64URL)', onChange: rerun },
          { type: 'checkbox', id: 'optPadding', label: 'Padding (=)', checked: true, onChange: rerun },
          { type: 'checkbox', id: 'optWrap', label: 'Wrap lines at 76', onChange: rerun },
        ] },
        { label: 'Reset', items: [
          { type: 'button', id: 'btnReset', label: 'Reset', icon: 'rotate-ccw', title: 'Restore default options', onClick: resetOptions },
          std.clear(),
        ] },
      ],
    });
    const input = /** @type {import('../../ui/editor.js').Editor} */ (ws.input);
    const opt = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (ws.toolbar.get(id));

    function opts() {
      return { urlSafe: opt('optUrlSafe').checked, padding: opt('optPadding').checked, wrap: opt('optWrap').checked ? 76 : 0 };
    }

    /** @param {'encode' | 'decode'} action */
    function run(action) {
      const text = input.value;
      lastAction = action;
      if (!text) {
        ws.output.clear();
        ctx.status('error', 'Input is empty. Type or paste some text first.');
        return;
      }
      try {
        if (action === 'encode') {
          const o = opts();
          ws.output.set(encode(text, o));
          ctx.status('ok', 'Encoded ' + new TextEncoder().encode(text).length.toLocaleString() + ' bytes (UTF-8) to ' + (o.urlSafe ? 'Base64URL' : 'Base64'));
        } else {
          const out = decode(text);
          ws.output.set(out);
          ctx.status('ok', 'Decoded to ' + out.length.toLocaleString() + ' characters of UTF-8 text');
        }
        input.clearError();
      } catch (e) {
        if (!(e instanceof Base64Error)) throw e;
        ws.output.clear();
        ctx.status('error', 'Cannot decode: ' + e.message);
        if (typeof e.pos === 'number') input.markError(countLines(text.slice(0, e.pos)), e.pos);
      }
    }

    function swap() {
      if (!ws.output.text) { ctx.status('error', 'Nothing to swap yet'); return; }
      ws.setInput(ws.output.text);
      ws.inputMeta.textContent = textMeta(input.value);
      ws.output.clear();
      ctx.status('', 'Output moved to input');
    }

    function resetOptions() {
      opt('optUrlSafe').checked = false;
      opt('optPadding').checked = true;
      opt('optWrap').checked = false;
      ctx.status('', 'Options reset to defaults');
    }

    ctx.onPrimaryShortcut(() => run(lastAction));
  },
};
