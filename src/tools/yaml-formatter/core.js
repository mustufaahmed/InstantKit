// @ts-nocheck
/*
 * YAML formatting, validation and YAML -> JSON conversion on top of the `yaml` library
 * (eemeli/yaml v2, vendor/yaml.js). Comments are preserved when formatting because the
 * document AST (not plain JS data) is re-serialised. No DOM; runs in the worker, on the
 * main thread (fallback, loaded lazily) and in Node.
 */
import * as YAML from '../../../vendor/yaml.js';

export class YamlError extends Error {
  /** issues: [{ message, line, col, pos, code, context, doc, severity }] */
  constructor(message, issues) {
    super(message);
    this.name = 'YamlError';
    this.issues = issues || [];
  }
}

/** Split a prettyErrors message into its one-line summary and the source excerpt. */
function splitMessage(msg) {
  const m = /^([\s\S]*?) at line \d+, column \d+:?\n?([\s\S]*)$/.exec(msg);
  if (!m) return { text: msg.split('\n')[0], context: '' };
  return { text: m[1], context: m[2].replace(/^\n+|\n+$/g, '') };
}

function toIssue(e, docIndex, severity) {
  const parts = splitMessage(String(e.message));
  const lp = e.linePos && e.linePos[0];
  return {
    severity,
    code: e.code || '',
    message: parts.text,
    context: parts.context,
    line: lp ? lp.line : 1,
    col: lp ? lp.col : 1,
    pos: e.pos ? e.pos[0] : 0,
    doc: docIndex + 1,
  };
}

/**
 * Duplicate mapping keys, found in linear time. (The library's own check,
 * uniqueKeys, compares every pair of keys and takes many seconds on large
 * mappings, so it is disabled and replaced by this equivalent check: scalar
 * keys are duplicates when their resolved values are equal, e.g. 1 and 0x1.)
 */
function duplicateKeys(YAML, doc, docIndex, src, lc) {
  const found = [];
  YAML.visit(doc, {
    Map(_, map) {
      const seen = new Set();
      for (const pair of map.items) {
        const k = pair.key;
        let id;
        if (k === null || k === undefined) id = 'null:';
        else if (YAML.isScalar(k)) id = (k.value === null ? 'null' : typeof k.value) + ':' + String(k.value);
        else continue;
        if (seen.has(id)) {
          const pos = k && k.range ? k.range[0] : (pair.value && pair.value.range ? pair.value.range[0] : 0);
          const lp = lc.linePos(pos);
          const lineStart = lc.lineStarts[lp.line - 1] || 0;
          let lineEnd = src.indexOf('\n', lineStart);
          if (lineEnd === -1) lineEnd = src.length;
          const lineText = src.slice(lineStart, lineEnd).replace(/\r$/, '');
          found.push({
            severity: 'error', code: 'DUPLICATE_KEY', message: 'Map keys must be unique',
            context: lineText.length > 200 ? '' : lineText + '\n' + ' '.repeat(lp.col - 1) + '^',
            line: lp.line, col: lp.col, pos, doc: docIndex + 1,
          });
        } else seen.add(id);
      }
    },
  });
  return found;
}

/**
 * Parse a (possibly multi-document) YAML stream.
 * Returns { docs, empty, comment, errors: [issue], warnings: [issue] }.
 */
export function analyze(src) {

  const lc = new YAML.LineCounter();
  const docs = YAML.parseAllDocuments(src, { prettyErrors: true, logLevel: 'error', uniqueKeys: false, lineCounter: lc });
  const errors = [];
  const warnings = [];
  if (docs.errors) docs.errors.forEach((e) => errors.push(toIssue(e, 0, 'error')));
  if (docs.warnings) docs.warnings.forEach((e) => warnings.push(toIssue(e, 0, 'warning')));
  const list = Array.isArray(docs) ? docs : [];
  list.forEach((d, i) => {
    d.errors.forEach((e) => errors.push(toIssue(e, i, 'error')));
    d.warnings.forEach((e) => warnings.push(toIssue(e, i, 'warning')));
    duplicateKeys(YAML, d, i, src, lc).forEach((e) => errors.push(e));
  });
  errors.sort((a, b) => a.pos - b.pos);
  warnings.sort((a, b) => a.pos - b.pos);
  return { docs: list, empty: list.length === 0, comment: docs.comment || '', errors, warnings };
}

export function describe(issue) {
  return issue.message + ' (line ' + issue.line + ', column ' + issue.col + ')';
}

function failOnErrors(a) {
  if (a.errors.length) {
    const n = a.errors.length;
    throw new YamlError(describe(a.errors[0]) + (n > 1 ? ' \u2014 and ' + (n - 1) + ' more error' + (n > 2 ? 's' : '') : ''), a.errors);
  }
}

function commentBlock(comment) {
  return comment ? comment.split('\n').map((l) => '#' + l).join('\n') + '\n' : '';
}

/**
 * Re-serialise YAML with consistent indentation, keeping comments, anchors,
 * tags and every document of a multi-document stream.
 * opts: { indent: 2 | 4 }. Throws YamlError if the input has errors.
 * Returns { text, docs, warnings }.
 */
export function format(src, opts) {
  const indent = (opts && opts.indent) || 2;
  const a = analyze(src);
  failOnErrors(a);
  if (a.empty) return { text: commentBlock(a.comment), docs: 0, warnings: a.warnings };
  let text = '';
  a.docs.forEach((d, i) => {
    // Every document after the first needs a '---' marker unless the previous one ended with '...'.
    if (i > 0 && d.directives && !d.directives.docStart && !/(^|\n)\.\.\.\n$/.test(text)) d.directives.docStart = true;
    text += d.toString({ indent, lineWidth: 0, minContentWidth: 0 });
  });
  return { text, docs: a.docs.length, warnings: a.warnings };
}

/** Validate only. Returns the analysis summary (never throws for YAML errors). */
export function validate(src) {
  const a = analyze(src);
  return { valid: a.errors.length === 0, docs: a.docs.length, errors: a.errors, warnings: a.warnings };
}

/**
 * Convert YAML to JSON text. A single document becomes one JSON value; a
 * multi-document stream becomes a JSON array of documents.
 * Returns { text, docs, notes: [string] }.
 */
export function toJSON(src, opts) {
  const indent = opts && opts.indent !== undefined ? opts.indent : 2;
  const a = analyze(src);
  failOnErrors(a);
  if (a.empty) throw new YamlError('The YAML contains no documents (only comments or whitespace)', []);
  let values;
  try {
    values = a.docs.map((d) => d.toJS({ maxAliasCount: 100 }));
  } catch (e) {
    if (e instanceof ReferenceError || /alias/i.test(e.message)) {
      throw new YamlError('Cannot convert to JSON: ' + e.message + ' (too many alias expansions; "billion laughs" protection)', []);
    }
    throw new YamlError('Cannot convert to JSON: ' + e.message, []);
  }
  let nonFinite = 0;
  let binary = 0;
  const replacer = (k, v) => {
    if (typeof v === 'number' && !isFinite(v)) { nonFinite++; return null; }
    if (typeof v === 'bigint') return v.toString();
    if (v instanceof Uint8Array) {
      binary++;
      let s = '';
      for (let i = 0; i < v.length; i++) s += String.fromCharCode(v[i]);
      return btoa(s);
    }
    return v;
  };
  let text;
  try {
    text = JSON.stringify(a.docs.length === 1 ? values[0] : values, replacer, indent);
  } catch (e) {
    if (/circular/i.test(e.message)) {
      throw new YamlError('Cannot convert to JSON: an alias refers to its own anchor (circular structure), which JSON cannot represent', []);
    }
    throw new YamlError('Cannot convert to JSON: ' + e.message, []);
  }
  if (text === undefined) text = 'null';
  const notes = [];
  if (a.docs.length > 1) notes.push(a.docs.length + ' documents converted to a JSON array');
  if (nonFinite) notes.push(nonFinite + ' non-finite number(s) (.inf / .nan) written as null');
  if (binary) notes.push(binary + ' !!binary value(s) written as Base64 strings');
  return { text, docs: a.docs.length, notes, warnings: a.warnings };
}


/**
 * Worker / fallback entry point. YAML errors are returned as data ({ failed: { message, issues } })
 * rather than thrown, so the issue list survives the worker boundary.
 * payload: { op: 'format' | 'json' | 'validate', text, indent }
 */
export function run(p) {
  try {
    if (p.op === 'format') return format(p.text, { indent: p.indent });
    if (p.op === 'json') return toJSON(p.text, { indent: p.indent });
    return validate(p.text);
  } catch (e) {
    if (e instanceof YamlError) return { failed: { message: e.message, issues: e.issues } };
    throw e;
  }
}
