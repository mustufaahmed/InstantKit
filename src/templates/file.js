// @ts-check
/**
 * Template 5 — File processing tools (PDF, CSV, Excel, ZIP, conversions).
 *   toolbar
 *   files + options | results
 * Local file selection (picker + drag-and-drop), file list with sizes, size/memory limits,
 * progress with cancellation, and local download of results. Files never leave the browser.
 */
import { h, icon } from '../ui/dom.js';
import { createToolbar } from '../ui/toolbar.js';
import { dropzone, fileInfo, progress, button, emptyState } from '../ui/components.js';
import { pickFiles, onFileDrop } from '../ui/io.js';
import { sizeLabel } from '../ui/editor.js';
import { createWorkspace } from './workspace.js';

/**
 * @param {import('../registry/types.js').ToolContext} ctx
 * @param {{
 *   accept: string, multiple?: boolean, maxFileBytes: number, maxTotalBytes?: number,
 *   dropTitle?: string, dropHint?: string,
 *   options?: Node[], toolbar: import('../ui/toolbar.js').ToolbarGroup[],
 *   resultTitle: string, emptyResult?: string,
 *   onFilesChange?: (files: File[]) => void,
 * }} o
 */
export function createFileWorkspace(ctx, o) {
  /** @type {File[]} */
  let files = [];
  const list = h('div', { class: 'file-list', id: 'fileList', style: { display: 'flex', flexDirection: 'column', gap: '8px' } });
  const pick = async () => add(await pickFiles({ accept: o.accept, multiple: o.multiple }));
  const zone = dropzone({ id: 'dropzone', title: o.dropTitle || (o.multiple ? 'Choose files or drop them here' : 'Choose a file or drop it here'), hint: o.dropHint || ('Up to ' + sizeLabel(o.maxFileBytes, 'bytes') + ' · processed on this device'), onActivate: pick });
  onFileDrop(zone, add, ctx.signal);
  const filesBody = h('div', { class: 'panel-body', style: { display: 'flex', flexDirection: 'column', gap: '16px' } }, zone, list, ...(o.options || []));
  const filesPanel = h('section', { class: 'panel', id: 'filesPanel', 'aria-labelledby': 'filesTitle' },
    h('div', { class: 'panel-head' }, h('h2', { id: 'filesTitle' }, o.multiple ? 'Files' : 'File')), filesBody);

  const bar = progress({ id: 'fileProgress', label: 'Processing progress' });
  const cancelBtn = button({ label: 'Cancel', id: 'btnCancel', size: 'sm', icon: 'x' });
  const progressRow = h('div', { id: 'progressRow', hidden: true, style: { display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 12px', borderBottom: '1px solid var(--border)' } },
    h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('div', { style: { flex: '1' } }, bar.el), cancelBtn);
  const resultBody = h('div', { class: 'panel-body', id: 'resultBody' }, emptyState({ icon: 'file', title: o.emptyResult || 'Results appear here' }));
  const resultMeta = h('span', { class: 'meta', id: 'resultMeta' });
  const resultPanel = h('section', { class: 'panel', id: 'resultPanel', 'aria-labelledby': 'resultTitle' },
    h('div', { class: 'panel-head' }, h('h2', { id: 'resultTitle' }, o.resultTitle), resultMeta), progressRow, resultBody);

  const toolbar = createToolbar(o.toolbar, { label: ctx.entry.name + ' actions' });
  const ws = createWorkspace(ctx, { template: 'file', toolbar, a: filesPanel, b: resultPanel });

  /** @param {File[]} incoming */
  function add(incoming) {
    if (!incoming.length) return;
    const next = o.multiple ? [...files] : [];
    for (const f of o.multiple ? incoming : incoming.slice(0, 1)) {
      if (f.size > o.maxFileBytes) { ctx.status('error', f.name + ' is ' + sizeLabel(f.size, 'bytes') + '; the limit is ' + sizeLabel(o.maxFileBytes, 'bytes') + ' to keep the browser responsive.'); continue; }
      next.push(f);
    }
    const total = next.reduce((s, f) => s + f.size, 0);
    if (o.maxTotalBytes && total > o.maxTotalBytes) { ctx.status('error', 'Selected files total ' + sizeLabel(total, 'bytes') + '; the limit is ' + sizeLabel(o.maxTotalBytes, 'bytes') + '.'); return; }
    files = next;
    renderList();
    if (o.onFilesChange) o.onFilesChange(files);
  }

  function renderList() {
    list.replaceChildren(...files.map((f, i) => fileInfo({ name: f.name, size: sizeLabel(f.size, 'bytes') },
      h('button', { type: 'button', class: 'icon-btn sm', 'aria-label': 'Remove ' + f.name, style: { marginLeft: 'auto' }, onClick: () => { files.splice(i, 1); renderList(); if (o.onFilesChange) o.onFilesChange(files); } }, icon('x')))));
  }

  /** @type {(() => void) | null} */
  let onCancel = null;
  cancelBtn.addEventListener('click', () => { if (onCancel) onCancel(); });

  return {
    ws, toolbar, filesPanel, resultPanel, resultBody, resultMeta,
    get files() { return files; },
    pick,
    clearFiles() { files = []; renderList(); if (o.onFilesChange) o.onFilesChange(files); },
    /** Show progress (0..1) with a cancel handler; pass null to hide. @param {number | null} fraction @param {() => void} [cancel] */
    setProgress(fraction, cancel) {
      progressRow.hidden = fraction === null;
      if (fraction !== null) bar.set(fraction);
      onCancel = cancel || null;
      cancelBtn.hidden = !cancel;
    },
  };
}
