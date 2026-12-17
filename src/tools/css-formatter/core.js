// @ts-nocheck -- the minifier below is a verbatim port of the original, tested js/core/minify.js.
/*
 * CSS Formatter core (port of js/core/formatters.js + the CSS part of js/core/minify.js). No DOM.
 *
 *   run({ op: 'load' | 'beautify' | 'minify', text, options: { indent, keepLicense } })
 *     -> Promise<{ text } | { loaded: true }>
 *
 * The minifier uses a tokenizer that keeps strings, url(...) and escapes intact; comments are
 * removed (except /*! licence comments), whitespace is collapsed and only dropped next to
 * punctuation where the CSS grammar makes it insignificant.
 */
import { beautifyOptions } from '../_shared-formatters/core.js';

/** @type {Promise<any> | null} */
let lib = null;
/** Lazily import the vendored js-beautify CSS beautifier (default export). */
export function loadLibrary() {
  // (The cast stops tsc from type-checking the minified bundle; the specifier stays a literal.)
  if (!lib) lib = import(/** @type {string} */ ('../../../vendor/beautify-css.js')).then((m) => m.default).catch((e) => { lib = null; throw e; });
  return lib;
}

/**
 * @param {string} text
 * @param {{ indent?: string }} o
 * @param {(text: string, options: any) => string} cssBeautify
 */
export function beautifyCSS(text, o, cssBeautify) {
  return cssBeautify(text, Object.assign(beautifyOptions(o), { selector_separator_newline: true, newline_between_rules: true }));
}

/** @param {{ op: string, text?: string, options?: any }} req */
export async function run(req) {
  const o = req.options || {};
  const text = req.text || '';
  if (req.op === 'load') { await loadLibrary(); return { loaded: true }; }
  if (req.op === 'beautify') return { text: beautifyCSS(text, o, await loadLibrary()) };
  if (req.op === 'minify') return { text: minifyCSS(text, { keepLicense: o.keepLicense !== false }) };
  throw new Error('Unknown operation css:' + req.op);
}

/* ---------------------------------------------------------------------------
 * Minifier
 * ------------------------------------------------------------------------- */

/**
 * Tokenize CSS into {t, v}: t = 'str' | 'url' | 'comment' | 'ws' | 'punct' | 'word'.
 * Strings, url(...) bodies and backslash escapes are kept verbatim.
 */
export function tokenizeCSS(css) {
  const tokens = [];
  const n = css.length;
  let i = 0;
  let word = '';
  const flush = () => { if (word) { tokens.push({ t: 'word', v: word }); word = ''; } };
  while (i < n) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      flush();
      let end = css.indexOf('*/', i + 2);
      end = end === -1 ? n : end + 2;
      tokens.push({ t: 'comment', v: css.slice(i, end) });
      i = end;
    } else if (c === '"' || c === "'") {
      flush();
      let j = i + 1;
      while (j < n && css[j] !== c && css[j] !== '\n') j += css[j] === '\\' ? 2 : 1;
      j = Math.min(n, j + 1);
      tokens.push({ t: 'str', v: css.slice(i, j) });
      i = j;
    } else if (c === '\\') {
      word += css.slice(i, i + 2);
      i += 2;
    } else if (/[ \t\n\r\f]/.test(c)) {
      flush();
      let j = i;
      while (j < n && /[ \t\n\r\f]/.test(css[j])) j++;
      tokens.push({ t: 'ws', v: ' ' });
      i = j;
    } else if (c === '(' && /(^|[^\w-])url$/i.test(word) && !/^\s*["']/.test(css.slice(i + 1, i + 200))) {
      // Unquoted url(...): everything up to the closing paren is literal.
      let j = i + 1;
      while (j < n && css[j] !== ')') j += css[j] === '\\' ? 2 : 1;
      j = Math.min(n, j + 1);
      word += css.slice(i, j).replace(/^\(\s+/, '(').replace(/\s+\)$/, ')');
      flush();
      tokens[tokens.length - 1].t = 'url';
      i = j;
    } else if ('{}()[];:,>~+=!/*'.includes(c)) {
      flush();
      tokens.push({ t: 'punct', v: c });
      i++;
    } else {
      word += c;
      i++;
    }
  }
  flush();
  return tokens;
}

/**
 * Mark each token as being in a selector/at-rule prelude (statement ends with '{'
 * or starts with '@') or in a declaration (ends with ';' or '}').
 */
function markContexts(tokens) {
  const prelude = new Uint8Array(tokens.length);
  let start = 0;
  let depth = 0;
  const close = (end, isPrelude) => {
    let first = start;
    while (first < end && (tokens[first].t === 'ws' || tokens[first].t === 'comment')) first++;
    const atRule = first < end && tokens[first].t === 'word' && tokens[first].v[0] === '@';
    if (isPrelude || atRule) prelude.fill(1, start, end + 1);
    start = end + 1;
  };
  for (let k = 0; k < tokens.length; k++) {
    const tk = tokens[k];
    if (tk.t !== 'punct') continue;
    if (tk.v === '(' || tk.v === '[') depth++;
    else if ((tk.v === ')' || tk.v === ']') && depth > 0) depth--;
    else if (depth === 0 && tk.v === '{') close(k, true);
    else if (depth === 0 && (tk.v === ';' || tk.v === '}')) close(k, false);
  }
  close(tokens.length - 1, false);
  return prelude;
}

// Characters that would merge into a single token if the tokens on both sides touched.
const NAME_CHAR = /[\w\-\u0080-\uffff\\]/;
function wouldMerge(prevCh, nextStr) {
  if (NAME_CHAR.test(prevCh) && NAME_CHAR.test(nextStr[0])) return true;
  return /\d/.test(prevCh) && /^\.\d/.test(nextStr); // 1/**/.5 must not become 1.5
}

/** Minify CSS. opts: { keepLicense: true } keeps /*! comments. */
export function minifyCSS(css, opts) {
  opts = opts || {};
  const keepLicense = opts.keepLicense !== false;
  const tokens = tokenizeCSS(css);
  const prelude = markContexts(tokens);
  const out = [];
  let depth = 0; // ( ) nesting
  let braces = 0; // { } nesting
  let pendingSpace = false;
  let lastTok = null; // last emitted token

  const DROP_BOTH = new Set(['{', '}', ';', ',', '!']);

  function needsSpace(prev, next, nextIdx) {
    if (!prev) return false;
    const a = prev.v;
    const b = next.v;
    if (prev.t === 'punct') {
      if (DROP_BOTH.has(a) || a === '(') return false;
      if (a === ':' && !prev.prelude) return false;
      if ((a === '>' || a === '~' || a === '+') && prev.depth === 0 && prev.prelude) return false;
    }
    if (prev.t === 'comment') return false; // a kept comment already separates tokens
    if (next.t === 'punct') {
      if (DROP_BOTH.has(b) || b === ')') return false;
      if (b === ':' && !prelude[nextIdx]) return false;
      if ((b === '>' || b === '~' || b === '+') && depth === 0 && prelude[nextIdx]) return false;
    }
    return true;
  }

  for (let k = 0; k < tokens.length; k++) {
    const tk = tokens[k];
    if (tk.t === 'ws') { pendingSpace = true; continue; }
    if (tk.t === 'comment') {
      if (keepLicense && tk.v.startsWith('/*!')) {
        if (pendingSpace && needsSpace(lastTok, tk, k)) out.push(' '); // `a /*!x*/ b` stays a descendant selector
        out.push(tk.v);
        lastTok = { t: 'comment', v: tk.v };
        pendingSpace = false;
        continue;
      }
      // A removed comment still separates tokens: `a/**/b` must not become `ab`.
      const prevCh = lastTok ? lastTok.v[lastTok.v.length - 1] : '';
      const next = tokens[k + 1];
      if (next && next.t !== 'ws' && next.t !== 'comment' && wouldMerge(prevCh, next.v)) pendingSpace = true;
      continue;
    }
    if (tk.t === 'punct' && tk.v === '}' && lastTok && lastTok.t === 'punct' && lastTok.v === ';') {
      out.pop(); // drop the last ';' before '}'
    }
    // Empty declarations inside a block (`a;;b`) are no-ops. (At the top
    // level a stray ';' belongs to the next rule's prelude, so it stays.)
    if (tk.t === 'punct' && tk.v === ';' && braces > 0 && lastTok && lastTok.t === 'punct' && lastTok.v === ';') {
      pendingSpace = false;
      continue;
    }
    if (tk.t === 'punct' && tk.v === '{') braces++;
    else if (tk.t === 'punct' && tk.v === '}' && braces > 0) braces--;
    if (pendingSpace && needsSpace(lastTok, tk, k)) out.push(' ');
    pendingSpace = false;
    if (tk.t === 'punct') {
      if (tk.v === '(') depth++;
      else if (tk.v === ')' && depth > 0) depth--;
    }
    out.push(tk.v);
    lastTok = { t: tk.t, v: tk.v, prelude: prelude[k] === 1, depth };
  }
  return out.join('');
}
