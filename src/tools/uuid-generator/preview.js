// @ts-check
/**
 * Show a possibly huge text in a read-only editor the way the io template does: outputs over
 * PREVIEW_LIMIT are cut at a line boundary with a note, while Copy/Download use the full text.
 * (Local copy: generator templates do not provide an output editor.)
 */
import { PREVIEW_LIMIT } from '../../templates/io.js';
import { textMeta } from '../../ui/editor.js';

/**
 * @param {import('../../ui/editor.js').Editor} editor
 * @param {HTMLElement} meta
 * @param {string} text
 */
export function setPreview(editor, meta, text) {
  let m = textMeta(text);
  if (text.length > PREVIEW_LIMIT) {
    let cut = text.lastIndexOf('\n', PREVIEW_LIMIT);
    if (cut < PREVIEW_LIMIT / 2) cut = PREVIEW_LIMIT;
    editor.set(text.slice(0, cut) + '\n\n\u2026 preview truncated \u2014 use Copy or Download for the full output \u2026', null);
    m += ' \u00b7 preview';
  } else {
    editor.set(text, null);
  }
  meta.textContent = m;
}
