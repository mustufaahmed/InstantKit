/*
 * JSON Formatter — everything runs locally in the browser.
 *
 * JSON.parse()/JSON.stringify() are NOT used for formatting: they turn numbers
 * into floats (9007199254740993 -> 9007199254740992, 4500.00 -> 4500).
 * Instead a small parser keeps every number and string exactly as written
 * (its raw source text), and the serializers write that text back out.
 */
(function () {
  'use strict';

  /* =====================================================================
   * Core: precision-preserving parser and serializers (no DOM)
   * ===================================================================== */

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

  const Core = { parse, format, toCSV, toXML, toYAML, JsonError };
  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
  if (typeof document === 'undefined') return;

  /* =====================================================================
   * UI
   * ===================================================================== */

  const LINE_H = 20;            // px, must match --line-h in style.css
  const HIGHLIGHT_LIMIT = 200000; // above this many characters, show plain text for speed
  const PREVIEW_LIMIT = 500000;   // larger outputs are previewed; Copy/Download use the full text

  const $ = (id) => document.getElementById(id);

  function escapeHtml(s) {
    return s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'));
  }

  const TOKEN_RE = /("(?:[^"\\\n]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}[\],:])/g;

  function highlightJSON(text) {
    let out = '';
    let last = 0;
    let m;
    TOKEN_RE.lastIndex = 0;
    while ((m = TOKEN_RE.exec(text))) {
      if (m.index > last) out += escapeHtml(text.slice(last, m.index));
      if (m[1]) {
        out += '<span class="' + (m[2] ? 'k' : 's') + '">' + escapeHtml(m[1]) + '</span>';
        if (m[2]) out += escapeHtml(m[2].slice(0, -1)) + '<span class="p">:</span>';
      } else if (m[3]) out += '<span class="n">' + m[3] + '</span>';
      else if (m[4]) out += '<span class="b">' + m[4] + '</span>';
      else out += '<span class="p">' + m[5] + '</span>';
      last = TOKEN_RE.lastIndex;
    }
    return out + escapeHtml(text.slice(last));
  }

  function countLines(s) {
    let c = 1;
    for (let i = s.indexOf('\n'); i !== -1; i = s.indexOf('\n', i + 1)) c++;
    return c;
  }

  const PAD_X = 12;               // horizontal padding of the code area, must match style.css
  const SIMPLE_LINE = /^[\x20-\x7e]*$/; // plain ASCII: wraps by character count in a monospace font
  const MEASURE_LIMIT = 20000;    // max non-ASCII lines measured exactly per refresh

  /**
   * A textarea layered over a highlighted <pre>, with a line-number gutter.
   * Long lines wrap (no horizontal scrolling); the gutter knows how many visual
   * rows each line takes and renders only the numbers currently in view.
   */
  function createEditor(host, opts) {
    host.className = 'editor';
    host.innerHTML =
      '<div class="gutter" aria-hidden="true"><div class="gutter-inner"></div></div>' +
      '<div class="code"><pre class="hl" aria-hidden="true"></pre><div class="mirror" aria-hidden="true"></div>' +
      '<textarea spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off"></textarea></div>';
    const gutter = host.querySelector('.gutter-inner');
    const pre = host.querySelector('pre');
    const mirror = host.querySelector('.mirror');
    const ta = host.querySelector('textarea');
    ta.placeholder = opts.placeholder || '';
    ta.readOnly = !!opts.readOnly;
    ta.setAttribute('aria-label', opts.label);

    let mode = 'json';
    let lines = 1;
    let errLine = 0;
    let rowTops = new Int32Array([0, 1]); // rowTops[k] = first visual row of line k; rowTops[lines] = total rows
    let charW = 0;

    function measureRows() {
      const parts = ta.value.split('\n');
      lines = parts.length;
      const rows = new Int32Array(lines).fill(1);
      const width = ta.clientWidth;
      if (width > 0) {
        const avail = width - PAD_X * 2;
        pre.style.width = width + 'px';
        mirror.style.width = avail + 'px';
        if (!charW) {
          const probe = document.createElement('span');
          probe.style.whiteSpace = 'pre';
          probe.textContent = '0'.repeat(200);
          mirror.appendChild(probe);
          charW = probe.getBoundingClientRect().width / 200;
          mirror.textContent = '';
        }
        const cols = Math.max(1, Math.floor(avail / charW + 0.01));
        const complex = [];
        for (let k = 0; k < lines; k++) {
          const len = parts[k].length;
          if (len > cols) rows[k] = Math.ceil(len / cols);
          if (len && !SIMPLE_LINE.test(parts[k])) complex.push(k);
        }
        // Tabs, CJK, emoji, etc. have variable width: let the browser measure those lines.
        if (complex.length && complex.length <= MEASURE_LIMIT) {
          const frag = document.createDocumentFragment();
          for (const k of complex) {
            const d = document.createElement('div');
            d.textContent = parts[k];
            frag.appendChild(d);
          }
          mirror.appendChild(frag);
          const kids = mirror.children;
          for (let j = 0; j < complex.length; j++) {
            rows[complex[j]] = Math.max(1, Math.round(kids[j].getBoundingClientRect().height / LINE_H));
          }
          mirror.textContent = '';
        }
      }
      rowTops = new Int32Array(lines + 1);
      for (let k = 0; k < lines; k++) rowTops[k + 1] = rowTops[k] + rows[k];
    }

    // Only the visible line numbers are rendered, so huge files stay fast.
    function renderGutter() {
      const top = ta.scrollTop;
      const firstRow = Math.floor(top / LINE_H);
      let lo = 0;
      let hi = lines - 1;
      while (lo < hi) { // last line starting at or before firstRow
        const mid = (lo + hi + 1) >> 1;
        if (rowTops[mid] <= firstRow) lo = mid; else hi = mid - 1;
      }
      const endRow = firstRow + Math.ceil(ta.clientHeight / LINE_H) + 2;
      let html = '';
      for (let k = lo; k < lines && rowTops[k] < endRow; k++) {
        const n = k + 1;
        html += (n === errLine ? '<span class="err">' + n + '</span>' : n) + '\n'.repeat(rowTops[k + 1] - rowTops[k]);
      }
      gutter.innerHTML = html;
      gutter.style.minWidth = 'calc(' + String(lines).length + 'ch + 18px)';
      gutter.style.transform = 'translateY(' + (rowTops[lo] * LINE_H - top) + 'px)';
    }

    function sync() {
      pre.style.transform = 'translateY(' + -ta.scrollTop + 'px)';
      renderGutter();
    }

    function refresh() {
      const text = ta.value;
      const plain = mode !== 'json' || text.length > HIGHLIGHT_LIMIT;
      host.classList.toggle('plain', plain);
      pre.innerHTML = plain ? '' : highlightJSON(text) + '\n';
      measureRows();
      sync();
    }

    let resizeQueued = false;
    window.addEventListener('resize', () => {
      if (resizeQueued) return;
      resizeQueued = true;
      requestAnimationFrame(() => { resizeQueued = false; measureRows(); sync(); });
    });
    ta.addEventListener('scroll', sync);
    ta.addEventListener('input', () => {
      errLine = 0;
      refresh();
      if (opts.onInput) opts.onInput();
    });
    refresh();

    return {
      ta,
      get value() { return ta.value; },
      set(text, newMode) {
        ta.value = text;
        mode = newMode || 'json';
        errLine = 0;
        ta.scrollTop = 0;
        refresh();
      },
      markError(line, pos) {
        errLine = line;
        refresh();
        ta.focus();
        ta.setSelectionRange(pos, Math.min(pos + 1, ta.value.length));
        ta.scrollTop = Math.max(0, rowTops[line - 1] * LINE_H - ta.clientHeight / 2);
        sync();
      },
      relayout() { measureRows(); sync(); },
      clearError() {
        if (errLine) { errLine = 0; refresh(); }
      },
    };
  }

  /* ---- Wiring ---- */

  const statusEl = $('status');
  const inputMeta = $('inputMeta');
  const outputMeta = $('outputMeta');
  const outputTitle = $('outputTitle');
  const fileInput = $('fileInput');

  const input = createEditor($('inputEditor'), {
    label: 'JSON input',
    placeholder: 'Paste JSON here, upload a file, or drop a .json file…\n\n{"name":"Hotel","price":4500.00,"active":true}',
    onInput: updateInputMeta,
  });
  const output = createEditor($('outputEditor'), {
    label: 'Output',
    placeholder: 'Output appears here',
    readOnly: true,
  });

  const OUTPUT_TYPES = {
    beautify: { title: 'JSON Output', file: 'formatted.json', mime: 'application/json' },
    minify: { title: 'JSON Output', file: 'minified.json', mime: 'application/json' },
    csv: { title: 'CSV Output', file: 'data.csv', mime: 'text/csv' },
    xml: { title: 'XML Output', file: 'data.xml', mime: 'application/xml' },
    yaml: { title: 'YAML Output', file: 'data.yaml', mime: 'application/yaml' },
  };
  let lastAction = null;
  let outputText = ''; // full output (the textarea may hold only a preview, and turns \r\n into \n)

  function sizeLabel(chars) {
    if (chars < 1024) return chars + ' chars';
    if (chars < 1048576) return (chars / 1024).toFixed(1) + ' KB';
    return (chars / 1048576).toFixed(1) + ' MB';
  }

  function linesLabel(text) {
    const c = countLines(text);
    return c.toLocaleString() + (c === 1 ? ' line' : ' lines');
  }

  function updateInputMeta() {
    const v = input.value;
    inputMeta.textContent = v ? linesLabel(v) + ' · ' + sizeLabel(v.length) : '';
  }

  function setStatus(kind, msg) {
    statusEl.className = 'status' + (kind ? ' ' + kind : '');
    statusEl.textContent = msg;
  }

  function describeRoot(root) {
    if (root.type === 'object') return 'object with ' + root.entries.length + ' ' + (root.entries.length === 1 ? 'key' : 'keys');
    if (root.type === 'array') return 'array with ' + root.items.length + ' ' + (root.items.length === 1 ? 'item' : 'items');
    return root.type;
  }

  /** Parse the input; on failure show the error and return null. */
  function parseInput() {
    const text = input.value;
    if (!text.trim()) {
      setStatus('error', 'Input is empty. Paste or upload some JSON first.');
      return null;
    }
    const t0 = performance.now();
    try {
      const root = parse(text);
      input.clearError();
      return { root, ms: performance.now() - t0 };
    } catch (e) {
      if (e instanceof JsonError) {
        setStatus('error', 'Invalid JSON: ' + e.message + ' (line ' + e.line + ', column ' + e.col + ')');
        input.markError(e.line, e.pos);
      } else if (e instanceof RangeError) {
        setStatus('error', 'Invalid JSON: nesting is too deep to process');
      } else {
        throw e;
      }
      return null;
    }
  }

  function showOutput(action, text) {
    const t = OUTPUT_TYPES[action];
    lastAction = action;
    outputTitle.textContent = t.title;
    outputText = text;
    const lineInfo = linesLabel(text) + ' · ' + sizeLabel(text.length);
    if (text.length > PREVIEW_LIMIT) {
      // Browsers render huge textareas very slowly, so show the beginning only.
      let cut = text.lastIndexOf('\n', PREVIEW_LIMIT);
      if (cut < PREVIEW_LIMIT / 2) cut = PREVIEW_LIMIT - (/[\uD800-\uDBFF]/.test(text[PREVIEW_LIMIT - 1]) ? 1 : 0);
      output.set(text.slice(0, cut) + '\n\n… preview truncated — use Copy or Download for the full output …', 'plain');
      outputMeta.textContent = lineInfo + ' · preview';
    } else {
      output.set(text, action === 'beautify' || action === 'minify' ? 'json' : 'plain');
      outputMeta.textContent = lineInfo;
    }
  }

  function indentStr() {
    return ' '.repeat(Number($('indent').value));
  }

  function run(action) {
    const parsed = parseInput();
    if (!parsed) return;
    const { root, ms } = parsed;
    const what = 'Valid JSON (' + describeRoot(root) + ')';
    if (action === 'validate') {
      setStatus('ok', what + ' · checked in ' + ms.toFixed(1) + ' ms');
      return;
    }
    const t0 = performance.now();
    let text;
    if (action === 'beautify') text = format(root, indentStr());
    else if (action === 'minify') text = format(root, '');
    else if (action === 'csv') text = toCSV(root);
    else if (action === 'xml') text = toXML(root, indentStr());
    else if (action === 'yaml') text = toYAML(root, indentStr());
    showOutput(action, text);
    const verb = { beautify: 'Beautified', minify: 'Minified' }[action] || 'Converted to ' + action.toUpperCase();
    setStatus('ok', what + ' · ' + verb + ' in ' + (ms + performance.now() - t0).toFixed(1) + ' ms');
  }

  function loadText(text, source) {
    input.set(text);
    updateInputMeta();
    if (source) setStatus('', 'Loaded ' + source);
    run('validate');
  }

  function loadFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => loadText(String(reader.result), file.name + ' (' + sizeLabel(file.size).replace('chars', 'bytes') + ')');
    reader.onerror = () => setStatus('error', 'Could not read file ' + file.name);
    reader.readAsText(file);
  }

  $('btnValidate').addEventListener('click', () => run('validate'));
  $('btnBeautify').addEventListener('click', () => run('beautify'));
  $('btnMinify').addEventListener('click', () => run('minify'));
  $('btnConvert').addEventListener('click', () => run($('convertTo').value));

  $('indent').addEventListener('change', () => {
    if (outputText && (lastAction === 'beautify' || lastAction === 'xml' || lastAction === 'yaml')) run(lastAction);
  });

  $('btnUpload').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    loadFile(fileInput.files[0]);
    fileInput.value = '';
  });

  $('btnPaste').addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) { setStatus('error', 'Clipboard is empty'); return; }
      loadText(text, 'from clipboard');
    } catch (e) {
      input.ta.focus();
      setStatus('', 'Clipboard access was blocked. Click in the input and press Ctrl+V (Cmd+V on Mac).');
    }
  });

  $('btnCopy').addEventListener('click', async () => {
    const text = outputText;
    if (!text) { setStatus('error', 'Nothing to copy yet'); return; }
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const tmp = document.createElement('textarea');
      tmp.value = text;
      document.body.appendChild(tmp);
      tmp.select();
      const ok = document.execCommand('copy');
      tmp.remove();
      if (!ok) { setStatus('error', 'Copy failed. Select the output and press Ctrl+C.'); return; }
    }
    setStatus('ok', 'Output copied to clipboard');
  });

  $('btnDownload').addEventListener('click', () => {
    const text = outputText;
    if (!text) { setStatus('error', 'Nothing to download yet'); return; }
    const t = OUTPUT_TYPES[lastAction] || OUTPUT_TYPES.beautify;
    const blob = new Blob([lastAction === 'csv' ? '\uFEFF' + text : text], { type: t.mime + ';charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = t.file;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setStatus('ok', 'Downloaded ' + t.file);
  });

  $('btnClear').addEventListener('click', () => {
    input.set('');
    output.set('');
    outputText = '';
    lastAction = null;
    outputTitle.textContent = 'JSON Output';
    outputMeta.textContent = '';
    updateInputMeta();
    setStatus('', 'Ready');
    input.ta.focus();
  });

  // Drag & drop a file onto the input panel
  const dropZone = $('inputEditor');
  dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('dragover'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    if (e.dataTransfer.files.length) loadFile(e.dataTransfer.files[0]);
  });

  // Ctrl/Cmd + Enter = Beautify
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run('beautify'); }
  });

  // Dark / light mode (initial theme is set in index.html before first paint)
  const themeBtn = $('btnTheme');
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    themeBtn.textContent = theme === 'dark' ? '\u2600 Light mode' : '\u263E Dark mode';
    themeBtn.setAttribute('aria-pressed', String(theme === 'dark'));
  }
  applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');
  themeBtn.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try { localStorage.setItem('jf-theme', next); } catch (e) { /* storage unavailable: theme lasts for this visit */ }
  });

  // Expose core for console/testing use
  window.JsonFormatterCore = Core;
})();
