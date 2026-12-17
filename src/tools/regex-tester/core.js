// @ts-check
/**
 * Regular expression testing helpers: flag support detection, match listing with capture
 * groups (numbered and named), and replacement. Uses the JavaScript engine's own RegExp, so
 * results are exactly what JavaScript does. No DOM; runs in the page, in a Web Worker and in Node.
 *
 * The worker is built from this module's own source (workerSource() -> Blob URL) rather than
 * loaded from a separate URL: after a runaway pattern (catastrophic backtracking) the worker
 * is terminated and re-created, and that must also work offline. `factory` must therefore stay
 * self-contained: it may not reference anything outside its own body.
 */

function factory() {
  'use strict';

  const ALL_FLAGS = ['g', 'i', 'm', 's', 'u', 'v', 'y', 'd'];
  const DEFAULT_LIMIT = 10000;

  /** Flags this JavaScript engine accepts (v needs ES2024, d ES2022). */
  function supportedFlags() {
    return ALL_FLAGS.filter((f) => {
      try { new RegExp('', f); return true; } catch (e) { return false; }
    });
  }

  /** Normalise a flag string: known flags only, no duplicates, canonical order. @param {string} [flags] */
  function normalizeFlags(flags) {
    return ALL_FLAGS.filter((f) => String(flags || '').indexOf(f) !== -1).join('');
  }

  /** Compile, throwing a SyntaxError with the engine's message on invalid input. @param {string} pattern @param {string} [flags] */
  function compile(pattern, flags) {
    return new RegExp(pattern, normalizeFlags(flags));
  }

  /** Index after a zero-length match: skip a whole surrogate pair in unicode mode. @param {string} text @param {number} index @param {boolean} unicode */
  function advance(text, index, unicode) {
    if (unicode && index + 1 < text.length) {
      const c = text.charCodeAt(index);
      if (c >= 0xd800 && c <= 0xdbff) {
        const d = text.charCodeAt(index + 1);
        if (d >= 0xdc00 && d <= 0xdfff) return index + 2;
      }
    }
    return index + 1;
  }

  /** @param {any} m @param {number} n */
  function describeMatch(m, n) {
    const groups = [];
    for (let i = 1; i < m.length; i++) {
      /** @type {{ n: number, value: string | null, start?: number, end?: number }} */
      const g = { n: i, value: m[i] === undefined ? null : m[i] };
      if (m.indices && m.indices[i]) { g.start = m.indices[i][0]; g.end = m.indices[i][1]; }
      groups.push(g);
    }
    const named = [];
    if (m.groups) {
      for (const name of Object.keys(m.groups)) {
        const v = m.groups[name];
        /** @type {{ name: string, value: string | null, start?: number, end?: number }} */
        const g = { name, value: v === undefined ? null : v };
        if (m.indices && m.indices.groups && m.indices.groups[name]) {
          g.start = m.indices.groups[name][0];
          g.end = m.indices.groups[name][1];
        }
        named.push(g);
      }
    }
    return { n, index: m.index, end: m.index + m[0].length, text: m[0], groups, named };
  }

  /**
   * List matches exactly as JavaScript finds them.
   * Without the g flag only the first match is returned (like RegExp#exec / String#match);
   * with y (sticky) matching must start at lastIndex, so a gap stops the search.
   * Returns { matches, truncated, limit, groupCount, groupNames, flags }.
   * @param {string} pattern @param {string} flags @param {string} text @param {{ limit?: number }} [opts]
   */
  function findMatches(pattern, flags, text, opts) {
    const limit = (opts && opts.limit) || DEFAULT_LIMIT;
    const re = compile(pattern, flags);
    const unicode = re.unicode || /** @type {any} */ (re).unicodeSets === true;
    const matches = [];
    let truncated = false;
    if (!re.global) {
      re.lastIndex = 0;
      const m = re.exec(text);
      if (m) matches.push(describeMatch(m, 1));
    } else {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text)) !== null) {
        if (matches.length >= limit) { truncated = true; break; }
        matches.push(describeMatch(m, matches.length + 1));
        if (m[0] === '') re.lastIndex = advance(text, re.lastIndex, unicode);
      }
    }
    // Group count/names from the pattern itself (valid even when nothing matched).
    const probe = /** @type {RegExpExecArray} */ (new RegExp('|' + pattern, re.flags.replace(/[gy]/g, '')).exec(''));
    const groupCount = probe.length - 1;
    const groupNames = probe.groups ? Object.keys(probe.groups) : [];
    return { matches, truncated, limit, groupCount, groupNames, flags: re.flags };
  }

  /** String#replace with the given pattern and flags ($1, $<name>, $&, $`, $', $$ supported). @param {string} pattern @param {string} flags @param {string} text @param {string} replacement */
  function replace(pattern, flags, text, replacement) {
    return text.replace(compile(pattern, flags), replacement);
  }

  /** Everything the tester needs in one call (used by the worker and the fallback). @param {{ pattern: string, flags: string, text: string, replacement?: string, limit?: number }} payload */
  function run(payload) {
    /** @type {ReturnType<typeof findMatches> & { replaced?: string }} */
    const res = findMatches(payload.pattern, payload.flags, payload.text, { limit: payload.limit });
    if (typeof payload.replacement === 'string') res.replaced = replace(payload.pattern, payload.flags, payload.text, payload.replacement);
    return res;
  }

  return { supportedFlags, normalizeFlags, compile, advance, findMatches, replace, run, ALL_FLAGS, DEFAULT_LIMIT };
}

/** Worker entry point: answers { id, payload } with { id, result } or { id, error }. */
function workerMain() {
  const g = /** @type {any} */ (self);
  g.onmessage = function (/** @type {MessageEvent} */ e) {
    const id = e.data.id;
    try {
      g.postMessage({ id, result: g.RegexCore.run(e.data.payload) });
    } catch (err) {
      const x = /** @type {any} */ (err) || {};
      g.postMessage({ id, error: { message: x.message, name: x.name } });
    }
  };
}

const api = factory();
export const { supportedFlags, normalizeFlags, compile, advance, findMatches, replace, run, ALL_FLAGS, DEFAULT_LIMIT } = api;

/** Complete source of a self-contained classic worker script (no imports, no network). */
export function workerSource() {
  return "'use strict';\nself.RegexCore = (" + factory.toString() + ')();\n(' + workerMain.toString() + ')();\n';
}
