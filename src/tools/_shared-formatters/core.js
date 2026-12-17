// @ts-check
/*
 * Helpers shared by the SQL / HTML / CSS / JavaScript formatter cores (ported from
 * js/core/formatters.js). Pure: no DOM, runs in Node, in module workers and on the main thread.
 */

/** A formatting error with an optional 1-based line / column and 0-based offset into the input. */
export class FormatError extends Error {
  /** @param {string} message @param {number} [line] @param {number} [col] @param {number} [pos] */
  constructor(message, line, col, pos) {
    super(message);
    this.name = 'FormatError';
    this.line = line;
    this.col = col;
    this.pos = pos;
  }
}

/**
 * 0-based character offset of a 1-based line / column in text.
 * @param {string} text @param {number} line @param {number} col
 */
export function posFromLineCol(text, line, col) {
  let pos = 0;
  for (let l = 1; l < line; l++) {
    const nl = text.indexOf('\n', pos);
    if (nl === -1) return text.length;
    pos = nl + 1;
  }
  return Math.min(text.length, pos + Math.max(0, col - 1));
}

/**
 * js-beautify indentation options from 'tab' | number of spaces.
 * @param {string | number | undefined} indent
 */
export function indentOptions(indent) {
  return indent === 'tab'
    ? { indent_size: 1, indent_char: '\t', indent_with_tabs: true }
    : { indent_size: Number(indent) || 2, indent_char: ' ', indent_with_tabs: false };
}

/**
 * Options common to every js-beautify call (HTML, CSS, JavaScript).
 * @param {{ indent?: string, wrap?: string | number }} o
 */
export function beautifyOptions(o) {
  return Object.assign(indentOptions(o.indent), {
    end_with_newline: false,
    preserve_newlines: true,
    max_preserve_newlines: 2,
    wrap_line_length: Number(o.wrap) || 0,
    eol: '\n',
  });
}
