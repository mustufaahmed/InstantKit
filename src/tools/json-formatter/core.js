// @ts-nocheck -- verbatim port of the original, tested JSON Formatter core (app.js).
/*
 * JSON Formatter core: precision-preserving parser and serializers (no DOM).
 *
 * JSON.parse()/JSON.stringify() are NOT used for formatting: they turn numbers
 * into floats (9007199254740993 -> 9007199254740992, 4500.00 -> 4500).
 * Instead a small parser keeps every number and string exactly as written
 * (its raw source text), and the serializers write that text back out.
 */
const MAX_DEPTH = 1000;
const NUM_RE = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const STR_CHUNK_RE = /[^"\\\u0000-\u001f]*/y; // run of ordinary string characters

class JsonError extends Error {
  constructor(message, pos, line, col) {
    super(message);
    this.pos = pos;
    this.line = line;
    this.col = col;
  }
}

function lineCol(text, pos) {
  let line = 1;
  let lastNl = -1;
  for (let i = text.indexOf('\n'); i !== -1 && i < pos; i = text.indexOf('\n', i + 1)) {
    line++;
    lastNl = i;
  }
  return { line, col: pos - lastNl };
}

/**
 * Parse JSON text into a tree whose leaves keep their original source text.
 * Nodes: {type:'object', entries:[[keyNode, valueNode]]}, {type:'array', items:[]},
 *        {type:'string'|'number'|'boolean'|'null', raw:'...'}
 */
function parse(text) {
  const n = text.length;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; // skip UTF-8 BOM

  function fail(msg, pos = i) {
    const { line, col } = lineCol(text, pos);
    throw new JsonError(msg, pos, line, col);
  }

  function describe(pos) {
    if (pos >= n) return 'end of input';
    const code = text.codePointAt(pos);
    if (code < 0x21 || (code >= 0x7f && code <= 0xa0) || code === 0xfeff || code === 0x2028 || code === 0x2029) {
      return 'invisible character U+' + code.toString(16).toUpperCase().padStart(4, '0');
    }
    return "'" + String.fromCodePoint(code) + "'";
  }

  function ws() {
    while (i < n) {
      const c = text.charCodeAt(i);
      if (c === 32 || c === 10 || c === 13 || c === 9) i++;
      else break;
    }
  }

  function value(depth) {
    if (depth > MAX_DEPTH) fail('Nesting is too deep (more than ' + MAX_DEPTH + ' levels)');
    ws();
    if (i >= n) fail('Unexpected end of input, expected a value');
    const c = text[i];
    if (c === '{') return object(depth);
    if (c === '[') return array(depth);
    if (c === '"') return string();
    if (c === '-' || (c >= '0' && c <= '9')) return number();
    if (text.startsWith('true', i)) { i += 4; return { type: 'boolean', raw: 'true' }; }
    if (text.startsWith('false', i)) { i += 5; return { type: 'boolean', raw: 'false' }; }
    if (text.startsWith('null', i)) { i += 4; return { type: 'null', raw: 'null' }; }
    if (c === "'") fail('Strings must use double quotes');
    if (c === '/') fail('Comments are not allowed in JSON');
    const word = /^(NaN|Infinity|undefined)\b/.exec(text.slice(i, i + 10));
    if (word) fail("'" + word[1] + "' is not valid JSON");
    fail('Unexpected ' + describe(i) + ', expected a value');
  }

  function object(depth) {
    i++; // {
    const entries = [];
    ws();
    if (text[i] === '}') { i++; return { type: 'object', entries }; }
    for (;;) {
      ws();
      if (text[i] !== '"') {
        if (i >= n) fail("Unexpected end of input, expected a property name or '}'");
        if (text[i] === '}' && entries.length) fail('Trailing comma is not allowed');
        if (text[i] === "'") fail('Property names must use double quotes');
        if (text[i] === '/') fail('Comments are not allowed in JSON');
        fail('Expected a property name in double quotes, found ' + describe(i));
      }
      const key = string();
      ws();
      if (text[i] !== ':') fail("Expected ':' after property name, found " + describe(i));
      i++;
      entries.push([key, value(depth + 1)]);
      ws();
      if (text[i] === ',') { i++; continue; }
      if (text[i] === '}') { i++; return { type: 'object', entries }; }
      if (i >= n) fail("Unexpected end of input, expected ',' or '}'");
      fail("Expected ',' or '}' after property value, found " + describe(i));
    }
  }

  function array(depth) {
    i++; // [
    const items = [];
    ws();
    if (text[i] === ']') { i++; return { type: 'array', items }; }
    for (;;) {
      ws();
      if (text[i] === ']' && items.length) fail('Trailing comma is not allowed');
      items.push(value(depth + 1));
      ws();
      if (text[i] === ',') { i++; continue; }
      if (text[i] === ']') { i++; return { type: 'array', items }; }
      if (i >= n) fail("Unexpected end of input, expected ',' or ']'");
      fail("Expected ',' or ']' after array item, found " + describe(i));
    }
  }

  function string() {
    const start = i++;
    for (;;) {
      STR_CHUNK_RE.lastIndex = i;
      STR_CHUNK_RE.exec(text);
      i = STR_CHUNK_RE.lastIndex;
      if (i >= n) fail('Unterminated string', start);
      const c = text.charCodeAt(i);
      if (c === 34) { i++; break; } // "
      if (c === 92) { // backslash
        const e = text[i + 1];
        if (e === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.substr(i + 2, 4))) fail('Invalid unicode escape, expected \\uXXXX');
          i += 6;
        } else if (e !== undefined && '"\\/bfnrt'.includes(e)) {
          i += 2;
        } else {
          fail('Invalid escape sequence \\' + (e === undefined ? '' : e));
        }
        continue;
      }
      if (c < 32) {
        fail(c === 10 || c === 13
          ? 'Unterminated string (line breaks inside strings must be written as \\n)'
          : 'Control characters inside strings must be escaped');
      }
      i++;
    }
    return { type: 'string', raw: text.slice(start, i) };
  }

  function number() {
    NUM_RE.lastIndex = i;
    const m = NUM_RE.exec(text);
    if (!m) fail(text.startsWith('-Infinity', i) ? "'-Infinity' is not valid JSON" : 'Invalid number');
    const end = i + m[0].length;
    const next = text[end];
    if (next !== undefined && /[0-9.eE+\-]/.test(next)) {
      if (/^-?0$/.test(m[0]) && next >= '0' && next <= '9') fail('Numbers cannot have leading zeros');
      fail('Invalid number', end);
    }
    i = end;
    return { type: 'number', raw: m[0] };
  }

  const root = value(0);
  ws();
  if (i < n) fail('Unexpected ' + describe(i) + ' after the end of the JSON value');
  return root;
}

/** Decoded text of a string node (safe: raw was validated by the parser). */
function str(node) {
  if (node.value === undefined) node.value = JSON.parse(node.raw);
  return node.value;
}

/** Beautify (indent = '  ' etc.) or minify (indent = ''). Leaves are written verbatim. */
function format(root, indent) {
  let out = '';
  const sep = indent ? '\n' : '';
  const colon = indent ? ': ' : ':';
  (function write(node, pad) {
    if (node.type === 'object') {
      const entries = node.entries;
      if (!entries.length) { out += '{}'; return; }
      const inner = sep + pad + indent;
      for (let k = 0; k < entries.length; k++) {
        out += (k ? ',' : '{') + inner + entries[k][0].raw + colon;
        write(entries[k][1], pad + indent);
      }
      out += sep + pad + '}';
    } else if (node.type === 'array') {
      const items = node.items;
      if (!items.length) { out += '[]'; return; }
      const inner = sep + pad + indent;
      for (let k = 0; k < items.length; k++) {
        out += (k ? ',' : '[') + inner;
        write(items[k], pad + indent);
      }
      out += sep + pad + ']';
    } else {
      out += node.raw;
    }
  })(root, '');
  return out;
}

/* ---- CSV: array of objects -> rows; nested objects flattened as a.b ---- */
function toCSV(root) {
  const rows = root.type === 'array' ? root.items : [root];
  const cols = [];
  const seen = new Set();
  const records = rows.map((row) => {
    const rec = new Map();
    if (row.type === 'object') flatten(row, '', rec);
    else rec.set('value', csvCell(row));
    rec.forEach((_, k) => { if (!seen.has(k)) { seen.add(k); cols.push(k); } });
    return rec;
  });
  if (!cols.length) return '';
  const lines = [cols.map(csvEscape).join(',')];
  records.forEach((rec) => lines.push(cols.map((c) => csvEscape(rec.has(c) ? rec.get(c) : '')).join(',')));
  return lines.join('\r\n');
}

function flatten(obj, prefix, rec) {
  obj.entries.forEach(([k, v]) => {
    const key = prefix + str(k);
    if (v.type === 'object' && v.entries.length) flatten(v, key + '.', rec);
    else rec.set(key, csvCell(v));
  });
}

function csvCell(node) {
  if (node.type === 'string') return str(node);
  if (node.type === 'null') return '';
  if (node.type === 'object' || node.type === 'array') return format(node, '');
  return node.raw; // number / boolean: exact original text
}

function csvEscape(s) {
  return /[",\r\n]|^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/* ---- XML: <root>, object keys become elements, array items become <item> ---- */
function toXML(root, indent) {
  const out = ['<?xml version="1.0" encoding="UTF-8"?>'];
  (function el(name, node, pad) {
    const tag = xmlName(name);
    if (node.type === 'object' && node.entries.length) {
      out.push(pad + '<' + tag + '>');
      node.entries.forEach(([k, v]) => el(str(k), v, pad + indent));
      out.push(pad + '</' + tag + '>');
    } else if (node.type === 'array' && node.items.length) {
      out.push(pad + '<' + tag + '>');
      node.items.forEach((v) => el('item', v, pad + indent));
      out.push(pad + '</' + tag + '>');
    } else if (node.type === 'object' || node.type === 'array' || node.type === 'null') {
      out.push(pad + '<' + tag + '/>');
    } else {
      const text = node.type === 'string' ? str(node) : node.raw;
      out.push(pad + '<' + tag + '>' + xmlEscape(text) + '</' + tag + '>');
    }
  })('root', root, '');
  return out.join('\n');
}

function xmlName(name) {
  let s = String(name).replace(/[^A-Za-z0-9_.\-·À-῿Ⰰ-퟿豈-﷏]/g, '_');
  if (!/^[A-Za-z_À-῿Ⰰ-퟿豈-﷏]/.test(s) || /^xml/i.test(s)) s = '_' + s;
  return s;
}

function xmlEscape(s) {
  return s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '') // not allowed in XML 1.0
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/* ---- YAML: block style; numbers keep their exact text ---- */
const YAML_PLAIN = /^[A-Za-z_À-῿Ⰰ-퟿][A-Za-z0-9_ .\/\-()À-῿Ⰰ-퟿]*$/;
const YAML_RESERVED = /^(true|false|yes|no|on|off|y|n|null)$/i;

function yamlString(s) {
  return YAML_PLAIN.test(s) && !YAML_RESERVED.test(s) && !/\s$/.test(s) ? s : JSON.stringify(s);
}

function yamlScalar(node) {
  if (node.type === 'string') return yamlString(str(node));
  if (node.type === 'object') return '{}';
  if (node.type === 'array') return '[]';
  return node.raw;
}

function isBlock(node) {
  return (node.type === 'object' && node.entries.length > 0) || (node.type === 'array' && node.items.length > 0);
}

function toYAML(root, indent) {
  if (!isBlock(root)) return yamlScalar(root);
  const lines = [];
  (function block(node, pad) {
    if (node.type === 'object') {
      node.entries.forEach(([k, v]) => {
        const key = yamlString(str(k));
        if (isBlock(v)) { lines.push(pad + key + ':'); block(v, pad + indent); }
        else lines.push(pad + key + ': ' + yamlScalar(v));
      });
    } else {
      node.items.forEach((v) => {
        if (!isBlock(v)) { lines.push(pad + '- ' + yamlScalar(v)); return; }
        const first = lines.length;
        block(v, pad + '  '); // children aligned after "- "
        lines[first] = pad + '- ' + lines[first].slice(pad.length + 2);
      });
    }
  })(root, '');
  return lines.join('\n');
}

export { parse, format, toCSV, toXML, toYAML, JsonError };
