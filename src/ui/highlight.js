// @ts-check
/**
 * Syntax highlighters for read-only display. They return HTML and escape every piece of
 * user text (output is placed in the editor overlay, never executed).
 */
import { escapeHtml } from './dom.js';

const JSON_TOKEN_RE = /("(?:[^"\\\n]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}[\],:])/g;

/** JSON highlighter (same colours as the original JSON Formatter). @param {string} text */
export function highlightJSON(text) {
  let out = '';
  let last = 0;
  let m;
  JSON_TOKEN_RE.lastIndex = 0;
  while ((m = JSON_TOKEN_RE.exec(text))) {
    if (m.index > last) out += escapeHtml(text.slice(last, m.index));
    if (m[1]) {
      out += '<span class="' + (m[2] ? 'k' : 's') + '">' + escapeHtml(m[1]) + '</span>';
      if (m[2]) out += escapeHtml(m[2].slice(0, -1)) + '<span class="p">:</span>';
    } else if (m[3]) out += '<span class="n">' + m[3] + '</span>';
    else if (m[4]) out += '<span class="b">' + m[4] + '</span>';
    else out += '<span class="p">' + m[5] + '</span>';
    last = JSON_TOKEN_RE.lastIndex;
  }
  return out + escapeHtml(text.slice(last));
}
