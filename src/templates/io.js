// @ts-check
/**
 * Template 1 — Input / output tools (formatters, encoders, validators).
 *   input panel | toolbar | output panel   (vertical, default on wide screens)
 *   toolbar / input panel | output panel   (horizontal)
 * Provides: input and output editors, output preview for huge results, Copy and Download in
 * the output header, meta (lines · size), drag-and-drop on the input, and standard actions.
 */
import { h } from '../ui/dom.js';
import { createEditor, textMeta, sizeLabel } from '../ui/editor.js';
import { createToolbar } from '../ui/toolbar.js';
import { button } from '../ui/components.js';
import { copyText, downloadFile, readClipboard, readFileText, pickFiles, onFileDrop } from '../ui/io.js';
import { createWorkspace } from './workspace.js';

/** Outputs larger than this are previewed (rendering huge textareas blocks the page). */
export const PREVIEW_LIMIT = 200000;

/**
 * @typedef {import('../registry/types.js').ToolContext} ToolContext
 * @typedef {import('../ui/toolbar.js').ToolbarGroup} ToolbarGroup
 * @typedef {import('../ui/editor.js').Editor} Editor
 *
 * @typedef {Object} SideOptions
 * @property {string} title
 * @property {string} [id]                 Editor host id (default inputEditor / outputEditor).
 * @property {string} [label]              Accessible name of the editor.
 * @property {string} [placeholder]
 * @property {((t: string) => string) | null} [highlight]
 * @property {Node[]} [headActions]        Extra buttons in the panel header.
 * @property {Node} [before]               Content above the editor (e.g. a pattern field).
 * @property {HTMLElement} [body]          Replace the editor with custom content.
 *
 * @typedef {Object} OutputOptions
 * @property {boolean} [copy]              Show Copy (default true).
 * @property {(() => { filename: string, mime: string, data?: string | Blob }) | null} [download]  Show Download.
 */

/**
 * @param {ToolContext} ctx
 * @param {{ input: SideOptions & { onInput?: (v: string) => void, accept?: string, onFile?: (text: string, file: File) => void }, output: SideOptions & OutputOptions, toolbar: ToolbarGroup[] }} o
 */
export function createIoWorkspace(ctx, o) {
  const signal = ctx.signal;

  /* ---------- input panel ---------- */
  const inputMeta = h('span', { class: 'meta', id: 'inputMeta' });
  const inputHost = h('div', { id: o.input.id || 'inputEditor' });
  const inputPanel = h('section', { class: 'panel', id: 'inputPanel', 'aria-labelledby': 'inputTitle' },
    h('div', { class: 'panel-head' }, h('h2', { id: 'inputTitle' }, o.input.title), inputMeta,
      o.input.headActions ? h('div', { class: 'actions' }, ...o.input.headActions) : null),
    o.input.before || null,
    o.input.body || inputHost);
  /** @type {Editor | null} */
  const input = o.input.body ? null : createEditor(inputHost, {
    label: o.input.label || o.input.title, placeholder: o.input.placeholder, highlight: o.input.highlight || null, signal,
    onInput: (v) => { inputMeta.textContent = textMeta(v); if (o.input.onInput) o.input.onInput(v); },
  });
  if (input) onFileDrop(inputHost, (files) => loadFile(files[0]), signal);

  /** Load a local file into the input (drag-and-drop or Upload). @param {File} file */
  async function loadFile(file) {
    try {
      const text = await readFileText(file);
      setInput(text);
      ctx.status('', 'Loaded ' + file.name + ' (' + sizeLabel(file.size, 'bytes') + ')');
      if (o.input.onFile) o.input.onFile(text, file);
    } catch (e) {
      ctx.status('error', /** @type {Error} */ (e).message);
    }
  }

  /** @param {string} text */
  function setInput(text) {
    if (!input) return;
    input.set(text);
    inputMeta.textContent = textMeta(text);
    if (o.input.onInput) o.input.onInput(text);
  }

  /* ---------- output panel ---------- */
  const outputMeta = h('span', { class: 'meta', id: 'outputMeta' });
  const outputTitle = h('h2', { id: 'outputTitle' }, o.output.title);
  const outputHost = h('div', { id: o.output.id || 'outputEditor' });
  let fullText = '';
  const actions = [...(o.output.headActions || [])];
  if (o.output.copy !== false) {
    actions.push(button({ label: 'Copy', id: 'btnCopy', icon: 'copy', size: 'sm', onClick: async () => {
      const text = fullText;
      if (!text) { ctx.status('error', 'Nothing to copy yet'); return; }
      if (await copyText(text)) ctx.status('ok', 'Output copied to clipboard');
      else ctx.status('error', 'Copy failed. Select the output and press Ctrl+C.');
    } }));
  }
  if (o.output.download) {
    const dl = o.output.download;
    actions.push(button({ label: 'Download', id: 'btnDownload', icon: 'download', size: 'sm', onClick: () => {
      const d = dl();
      const data = d.data !== undefined ? d.data : fullText;
      if (!data) { ctx.status('error', 'Nothing to download yet'); return; }
      downloadFile(data, d.filename, d.mime);
      ctx.status('ok', 'Downloaded ' + d.filename);
    } }));
  }
  const outputPanel = h('section', { class: 'panel', id: 'outputPanel', 'aria-labelledby': 'outputTitle' },
    h('div', { class: 'panel-head' }, outputTitle, outputMeta, actions.length ? h('div', { class: 'actions' }, ...actions) : null),
    o.output.before || null,
    o.output.body || outputHost);
  /** @type {Editor | null} */
  const outEditor = o.output.body ? null : createEditor(outputHost, {
    label: o.output.label || o.output.title, placeholder: o.output.placeholder || 'Output appears here', readOnly: true, highlight: o.output.highlight || null, signal,
  });

  const output = {
    editor: outEditor,
    /** Full output text (the editor may show only a preview). */
    get text() { return fullText; },
    /**
     * @param {string} text
     * @param {((t: string) => string) | null} [highlight]  undefined keeps the current highlighter
     */
    set(text, highlight) {
      fullText = text;
      let meta = textMeta(text);
      if (outEditor) {
        if (text.length > PREVIEW_LIMIT) {
          let cut = text.lastIndexOf('\n', PREVIEW_LIMIT);
          if (cut < PREVIEW_LIMIT / 2) cut = PREVIEW_LIMIT - (/[\uD800-\uDBFF]/.test(text[PREVIEW_LIMIT - 1]) ? 1 : 0);
          outEditor.set(text.slice(0, cut) + '\n\n\u2026 preview truncated \u2014 use Copy or Download for the full output \u2026', null);
          meta += ' \u00b7 preview';
        } else {
          outEditor.set(text, highlight);
        }
      }
      outputMeta.textContent = meta;
    },
    /** Set text for Copy/Download without an editor (custom output bodies). @param {string} text */
    setText(text) { fullText = text; },
    clear() { this.set(''); },
    /** @param {string} title */
    setTitle(title) { outputTitle.textContent = title; },
    meta: outputMeta,
  };

  /* ---------- workspace ---------- */
  const toolbar = createToolbar(o.toolbar, { label: ctx.entry.name + ' actions' });
  const ws = createWorkspace(ctx, { template: 'io', toolbar, a: inputPanel, b: outputPanel });

  return { ws, toolbar, input, output, inputPanel, outputPanel, inputMeta, setInput, loadFile };
}

/* ---------------- Standard actions ---------------- */

/**
 * Standard input actions shared by io tools: Paste, Upload, Clear.
 * @param {ToolContext} ctx
 * @param {() => ReturnType<typeof createIoWorkspace>} getWs  Lazy because actions are declared before the workspace exists.
 */
export function standardActions(ctx, getWs) {
  return {
    /** @param {(text: string) => void} [after] @returns {import('../ui/toolbar.js').ToolbarButton} */
    paste: (after) => ({ type: 'button', id: 'btnPaste', label: 'Paste', icon: 'clipboard-paste', onClick: async () => {
      const ws = getWs();
      try {
        const text = await readClipboard();
        if (!text) { ctx.status('error', 'Clipboard is empty'); return; }
        ws.setInput(text);
        ctx.status('', 'Pasted from clipboard');
        if (after) after(text);
      } catch (e) {
        ws.input && ws.input.focus();
        ctx.status('', 'Clipboard access was blocked. Click in the input and press Ctrl+V (\u2318V on Mac).');
      }
    } }),
    /** @param {string} accept @returns {import('../ui/toolbar.js').ToolbarButton} */
    upload: (accept) => ({ type: 'button', id: 'btnUpload', label: 'Upload', icon: 'upload', title: 'Open a local file (it is not uploaded anywhere)', onClick: async () => {
      const [file] = await pickFiles({ accept });
      if (file) getWs().loadFile(file);
    } }),
    /** @param {() => void} [extra] @returns {import('../ui/toolbar.js').ToolbarButton} */
    clear: (extra) => ({ type: 'button', id: 'btnClear', label: 'Clear', icon: 'trash-2', variant: 'danger', onClick: () => {
      const ws = getWs();
      ws.setInput('');
      ws.input && ws.input.clearError();
      ws.output.clear();
      if (extra) extra();
      ctx.status('', 'Ready');
      ws.input && ws.input.focus();
    } }),
  };
}
