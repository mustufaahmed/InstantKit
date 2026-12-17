// @ts-check
/*
 * JavaScript Formatter core (port of the JS parts of js/core/formatters.js and
 * js/workers/terser.worker.js). No DOM.
 * JavaScript is parsed and rewritten as text (js-beautify, Terser); it is never executed.
 *
 *   run({ op: 'load' | 'load-minify' | 'beautify' | 'minify', text, options })
 *     options: { indent, braceStyle, compress, mangle, keepLicense, module }
 *     -> Promise<{ text } | { loaded: true }>, minify rejects with FormatError { message, line, col, pos }.
 */
import { FormatError, posFromLineCol, beautifyOptions } from '../_shared-formatters/core.js';

export { FormatError };

/** @type {Promise<any> | null} */
let beautifyLib = null;
/** @type {Promise<any> | null} */
let terserLib = null;

/** Lazily import the vendored js-beautify JavaScript beautifier (default export). */
export function loadBeautifier() {
  // (The cast stops tsc from type-checking the minified bundle; the specifier stays a literal.)
  if (!beautifyLib) beautifyLib = import(/** @type {string} */ ('../../../vendor/beautify-js.js')).then((m) => m.default).catch((e) => { beautifyLib = null; throw e; });
  return beautifyLib;
}

/** Lazily import the vendored Terser ({ minify }). */
export function loadTerser() {
  // (The cast stops tsc from type-checking the minified bundle; the specifier stays a literal.)
  if (!terserLib) terserLib = import(/** @type {string} */ ('../../../vendor/terser.js')).catch((e) => { terserLib = null; throw e; });
  return terserLib;
}

/**
 * @param {string} text
 * @param {{ indent?: string, wrap?: string, braceStyle?: string }} o
 * @param {(text: string, options: any) => string} jsBeautify
 */
export function beautifyJS(text, o, jsBeautify) {
  return jsBeautify(text, Object.assign(beautifyOptions(o), {
    brace_style: o.braceStyle || 'collapse',
    space_in_empty_paren: false,
    jslint_happy: false,
  }));
}

/**
 * Options for Terser.minify from the page's checkboxes.
 * @param {{ compress?: boolean, mangle?: boolean, module?: boolean, keepLicense?: boolean }} o
 */
export function terserOptions(o) {
  return {
    compress: o.compress === false ? false : { passes: 1 },
    mangle: o.mangle !== false,
    module: !!o.module,
    format: { comments: o.keepLicense === false ? false : 'some' },
  };
}

/**
 * Convert a Terser parse error (line 1-based, col 0-based) to a FormatError.
 * @param {any} err @param {string} text
 */
export function terserError(err, text) {
  if (err && typeof err.line === 'number') {
    const col = (err.col || 0) + 1;
    const pos = typeof err.pos === 'number' ? err.pos : posFromLineCol(text, err.line, col);
    return new FormatError('Syntax error: ' + err.message + ' (line ' + err.line + ', column ' + col + ')', err.line, col, pos);
  }
  return new FormatError(String((err && err.message) || err));
}

/**
 * Minify with Terser (parses and rewrites; never executes the code).
 * @param {string} text @param {any} o
 */
export async function minifyJS(text, o) {
  const terser = await loadTerser();
  try {
    const out = await terser.minify(text, terserOptions(o || {}));
    return out.code || '';
  } catch (e) {
    throw terserError(e, text);
  }
}

/** @param {{ op: string, text?: string, options?: any }} req */
export async function run(req) {
  const o = req.options || {};
  const text = req.text || '';
  switch (req.op) {
    case 'load': await loadBeautifier(); return { loaded: true };
    case 'load-minify': await loadTerser(); return { loaded: true };
    case 'beautify': return { text: beautifyJS(text, o, await loadBeautifier()) };
    case 'minify': return { text: await minifyJS(text, o) };
    default: throw new Error('Unknown operation js:' + req.op);
  }
}
