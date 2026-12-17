// @ts-nocheck -- the minifier below is a verbatim port of the original, tested js/core/minify.js.
/*
 * HTML Formatter core (port of js/core/formatters.js + the HTML part of js/core/minify.js). No DOM.
 * HTML is handled as text only: it is never rendered, loaded into the DOM or executed.
 *
 *   run({ op: 'load' | 'beautify' | 'minify', text, options: { indent, wrap, indentInner, removeComments } })
 *     -> Promise<{ text } | { loaded: true }>
 *
 * The minifier is conservative: comments (not conditional comments) are removed, runs of
 * whitespace in text are collapsed to ONE space (never removed between inline content),
 * whitespace inside tags is collapsed outside quoted attribute values, and the contents of
 * <pre>, <textarea>, <script>, <style> (and other raw-text elements) are kept byte for byte.
 */
import { beautifyOptions } from '../_shared-formatters/core.js';

/** @type {Promise<any> | null} */
let lib = null;
/** Lazily import the vendored js-beautify HTML beautifier (default export). */
export function loadLibrary() {
  // (The cast stops tsc from type-checking the minified bundle; the specifier stays a literal.)
  if (!lib) lib = import(/** @type {string} */ ('../../../vendor/beautify-html.js')).then((m) => m.default).catch((e) => { lib = null; throw e; });
  return lib;
}

/**
 * @param {string} text
 * @param {{ indent?: string, wrap?: string, indentInner?: boolean, wrapAttributes?: string }} o
 * @param {(text: string, options: any) => string} htmlBeautify
 */
export function beautifyHTML(text, o, htmlBeautify) {
  return htmlBeautify(text, Object.assign(beautifyOptions(o), {
    indent_inner_html: !!o.indentInner,
    wrap_attributes: o.wrapAttributes || 'auto',
    indent_scripts: 'normal',
    // Template syntax ({{ }}, <% %>, …) is kept as written instead of being parsed.
    templating: ['auto'],
  }));
}

/** @param {{ op: string, text?: string, options?: any }} req */
export async function run(req) {
  const o = req.options || {};
  const text = req.text || '';
  if (req.op === 'load') { await loadLibrary(); return { loaded: true }; }
  if (req.op === 'beautify') return { text: beautifyHTML(text, o, await loadLibrary()) };
  if (req.op === 'minify') return { text: minifyHTML(text, { removeComments: o.removeComments !== false }) };
  throw new Error('Unknown operation html:' + req.op);
}

/* ---------------------------------------------------------------------------
 * Minifier
 * ------------------------------------------------------------------------- */


// Elements whose content must be kept exactly as written.
const RAW_ELEMENTS = new Set(['script', 'style', 'pre', 'textarea', 'xmp', 'plaintext', 'listing']);
// Whitespace-only text BETWEEN two of these tags is never rendered, so it can go.
const STRUCTURAL = new Set([
  '!doctype', 'html', 'head', 'body', 'meta', 'link', 'title', 'base', 'script', 'style', 'noscript',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'colgroup', 'col', 'caption',
]);
const HTML_WS = /[ \t\n\f\r]+/g; // HTML whitespace; U+00A0 (&nbsp;) is NOT whitespace
const TAG_NAME = /^<\/?([A-Za-z][^\s/>]*)/;

/** Scan a tag starting at text[i] === '<'; returns the index after its '>' (quotes respected). */
function tagEnd(text, i) {
  let j = i + 1;
  const n = text.length;
  while (j < n) {
    const c = text[j];
    if (c === '>') return j + 1;
    if ((c === '"' || c === "'") && /[=\s]/.test(text[j - 1] || '') && attrValueStart(text, j)) {
      const close = text.indexOf(c, j + 1);
      if (close === -1) return n;
      j = close + 1;
      continue;
    }
    j++;
  }
  return n;
}

// A quote opens an attribute value only right after '=' (optionally with spaces in between).
function attrValueStart(text, j) {
  let k = j - 1;
  while (k > 0 && /\s/.test(text[k])) k--;
  return text[k] === '=';
}

/** Collapse whitespace inside a tag, outside quoted attribute values. */
function compactTag(tag) {
  let out = '';
  let i = 0;
  const n = tag.length;
  while (i < n) {
    const c = tag[i];
    if ((c === '"' || c === "'") && attrValueStart(tag, i)) {
      const close = tag.indexOf(c, i + 1);
      const end = close === -1 ? n : close + 1;
      out += tag.slice(i, end);
      i = end;
    } else if (/[ \t\n\f\r]/.test(c)) {
      let j = i;
      while (j < n && /[ \t\n\f\r]/.test(tag[j])) j++;
      const next = tag[j];
      const prev = out[out.length - 1];
      // Drop around '=' (a = "b" -> a="b") and before the final '>'.
      // Not before '/>': <a href=x /> must not become href=x/>.
      if (next === '>' || next === '=' || prev === '=') { /* drop */ } else out += ' ';
      i = j;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/**
 * Minify HTML. opts: { removeComments: true }
 * Returns the minified string; never throws on malformed markup (it is passed through).
 */
export function minifyHTML(html, opts) {
  opts = opts || {};
  const removeComments = opts.removeComments !== false;
  const parts = []; // {type:'text'|'tag'|'keep', value, name}
  let text = '';
  let i = 0;
  const n = html.length;

  function flushText() {
    if (text) parts.push({ type: 'text', value: text });
    text = '';
  }

  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) { text += html.slice(i); break; }
    text += html.slice(i, lt);
    i = lt;
    if (html.startsWith('<!--', i)) {
      let end = html.indexOf('-->', i + 4);
      end = end === -1 ? n : end + 3;
      const comment = html.slice(i, end);
      if (!removeComments || /^<!--\s*(\[if\b|<!\[endif\])/i.test(comment)) {
        flushText();
        parts.push({ type: 'keep', value: comment });
      }
      // A removed comment adds nothing; surrounding text joins (whitespace collapses later).
      i = end;
      continue;
    }
    if (html.startsWith('<!', i) || html.startsWith('<?', i)) {
      // Doctype, CDATA, processing instruction / bogus comment: keep as is.
      const cdata = html.startsWith('<![CDATA[', i);
      let end = cdata ? html.indexOf(']]>', i) : html.indexOf('>', i);
      end = end === -1 ? n : end + (cdata ? 3 : 1);
      flushText();
      const value = html.slice(i, end);
      parts.push({ type: 'tag', value: cdata ? value : compactTag(value), name: /^<!doctype/i.test(value) ? '!doctype' : '!' });
      i = end;
      continue;
    }
    const m = TAG_NAME.exec(html.slice(i, i + 64));
    if (!m) { text += '<'; i++; continue; } // a literal '<' in text
    const end = tagEnd(html, i);
    const tag = html.slice(i, end);
    const name = m[1].toLowerCase();
    const closing = tag[1] === '/';
    flushText();
    parts.push({ type: 'tag', value: compactTag(tag), name });
    i = end;
    // (A trailing '/' does not close an HTML element, so <script/> still opens raw text.)
    if (!closing && RAW_ELEMENTS.has(name)) {
      if (name === 'plaintext') { parts.push({ type: 'keep', value: html.slice(i) }); break; }
      const re = new RegExp('</' + name + '(?=[\\s/>])', 'ig');
      re.lastIndex = i;
      const close = re.exec(html);
      const stop = close ? close.index : n;
      if (stop > i) parts.push({ type: 'keep', value: html.slice(i, stop) });
      i = stop;
    }
  }
  flushText();

  let out = '';
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k];
    if (p.type !== 'text') { out += p.value; continue; }
    let t = p.value.replace(HTML_WS, ' ');
    if (t === ' ') {
      const prev = parts[k - 1];
      const next = parts[k + 1];
      const prevName = prev && prev.type === 'tag' ? prev.name : (prev ? null : '!doctype');
      const nextName = next && next.type === 'tag' ? next.name : (next ? null : '!doctype');
      if (prevName && nextName && STRUCTURAL.has(prevName) && STRUCTURAL.has(nextName)) t = '';
    }
    if (k === 0) t = t.replace(/^ /, '');
    if (k === parts.length - 1) t = t.replace(/ $/, '');
    out += t;
  }
  return out;
}
