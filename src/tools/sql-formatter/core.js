// @ts-check
/*
 * SQL Formatter core (port of the SQL part of js/core/formatters.js). No DOM.
 * SQL is only parsed and pretty-printed by sql-formatter; it is never executed.
 * The library is imported on first use (in the worker, or on the main thread as a fallback).
 *
 *   run({ op: 'load' | 'beautify', text, options: { language, indent, keywordCase } })
 *     -> Promise<{ text } | { loaded: true }>, rejects with FormatError { message, line, col, pos }.
 */
import { FormatError, posFromLineCol } from '../_shared-formatters/core.js';

export { FormatError, posFromLineCol };

/** @type {Promise<any> | null} */
let lib = null;
/** Lazily import the vendored sql-formatter ({ format, supportedDialects }). */
export function loadLibrary() {
  // (The cast stops tsc from type-checking the minified bundle; the specifier stays a literal.)
  if (!lib) lib = import(/** @type {string} */ ('../../../vendor/sql-formatter.js')).catch((e) => { lib = null; throw e; });
  return lib;
}

/**
 * Turn sql-formatter's parse error message into a short one with line/column.
 *   'Parse error at token: «EOF» at line 1 column 18\nUnexpected EOF token: …'
 *   'Parse error: Unexpected ""abc" at line 1 column 8.'
 * @param {any} err @param {string} text
 */
export function sqlError(err, text) {
  const first = String((err && err.message) || err).split('\n')[0].trim();
  const m = /^Parse error(?: at token)?:\s*(.*?)\s+at line (\d+) column (\d+)\.?$/.exec(first);
  if (!m) return new FormatError(first.replace(/\.$/, ''));
  const line = Number(m[2]);
  const col = Number(m[3]);
  let what = m[1];
  if (what === '\u00abEOF\u00bb') what = 'Unexpected end of input';
  else if (!/^Unexpected\b/.test(what)) what = 'Unexpected ' + what;
  return new FormatError(what + ' (line ' + line + ', column ' + col + ')', line, col, posFromLineCol(text, line, col));
}

/**
 * @param {string} text
 * @param {{ language?: string, indent?: string, keywordCase?: string }} o
 * @param {{ format: (t: string, o: any) => string, supportedDialects: string[] }} sqlFormatter
 */
export function beautifySQL(text, o, sqlFormatter) {
  const language = o.language && sqlFormatter.supportedDialects.includes(o.language) ? o.language : 'sql';
  try {
    return sqlFormatter.format(text, {
      language,
      tabWidth: o.indent === 'tab' ? 4 : Number(o.indent) || 2,
      useTabs: o.indent === 'tab',
      keywordCase: ['upper', 'lower', 'preserve'].includes(/** @type {string} */ (o.keywordCase)) ? o.keywordCase : 'preserve',
      linesBetweenQueries: 1,
    });
  } catch (e) {
    throw sqlError(e, text);
  }
}

/** @param {{ op: string, text?: string, options?: any }} req */
export async function run(req) {
  const sqlFormatter = await loadLibrary();
  if (req.op === 'load') return { loaded: true };
  if (req.op === 'beautify') return { text: beautifySQL(req.text || '', req.options || {}, sqlFormatter) };
  throw new Error('Unknown operation sql:' + req.op);
}
