// @ts-nocheck -- ESM port of the original, tested diff-checker core (js/core); logic unchanged.
/*
 * Line diff for the Code Difference Checker. No DOM; runs in a Web Worker, on the main
 * thread (fallback) and in Node (tests). The jsdiff library (vendor/diff.js ESM namespace)
 * is passed in: it supplies the Myers diff for small regions and the word-level diff.
 *
 * Line matching: patience-style anchoring on lines that are unique in both inputs, then
 * Myers (jsdiff diffArrays) between anchors. Lines that occur in only one input can never
 * match and are removed before Myers runs, so very different inputs stay fast.
 *
 * Pairing: within each change block (consecutive deletions + additions between unchanged
 * lines) the i-th deleted line is paired with the i-th added line as a "modified" row;
 * leftover lines remain pure deletions or additions.
 */

const INTRALINE_LIMIT = 4000; // max combined length of a line pair for word highlighting
const MYERS_BUDGET = 2e7; // ~ (n + m) * maxEditLength cells per region

/** Normalise line endings and split into lines. */
function splitLines(text) {
  text = String(text == null ? '' : text);
  let crlf = 0;
  for (let i = text.indexOf('\r\n'); i !== -1; i = text.indexOf('\r\n', i + 2)) crlf++;
  const norm = crlf ? text.replace(/\r\n/g, '\n') : text;
  if (norm === '') return { lines: [], crlf, finalNewline: false, text: norm };
  const lines = norm.split('\n');
  const finalNewline = lines[lines.length - 1] === '';
  if (finalNewline) lines.pop();
  return { lines, crlf, finalNewline, text: norm };
}

/** Comparison key of a line under the ignore options. */
function keyFunction(opts) {
  const ws = opts.ignoreWhitespace || 'none';
  const lower = !!opts.ignoreCase;
  return (line) => {
    let s = line;
    if (ws === 'trailing') s = s.replace(/\s+$/, '');
    else if (ws === 'leading-trailing') s = s.trim();
    else if (ws === 'all') s = s.replace(/\s+/g, '');
    return lower ? s.toLowerCase() : s;
  };
}

/** Longest increasing subsequence (by .b) of items sorted by .a. O(k log k). */
function lis(items) {
  const tails = [];
  const prev = new Int32Array(items.length);
  for (let i = 0; i < items.length; i++) {
    const b = items[i].b;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (items[tails[mid]].b < b) lo = mid + 1; else hi = mid;
    }
    prev[i] = lo > 0 ? tails[lo - 1] : -1;
    tails[lo] = i;
  }
  const out = [];
  for (let i = tails.length ? tails[tails.length - 1] : -1; i !== -1; i = prev[i]) out.push(items[i]);
  return out.reverse();
}

/**
 * Match two integer sequences. Returns { pairs: [[ia, ib], ...] sorted, simplified }.
 * simplified = true when a region was too different to diff within budget and was
 * treated as fully replaced (still a correct diff, just not minimal).
 */
function matchSequences(A, B, Diff) {
  const pairs = [];
  let simplified = false;
  const stack = [[0, A.length, 0, B.length]];
  while (stack.length) {
    let [a0, a1, b0, b1] = stack.pop();
    while (a0 < a1 && b0 < b1 && A[a0] === B[b0]) pairs.push([a0++, b0++]);
    while (a0 < a1 && b0 < b1 && A[a1 - 1] === B[b1 - 1]) pairs.push([--a1, --b1]);
    if (a0 === a1 || b0 === b1) continue;

    // Unique-in-both anchors.
    const cnt = new Map();
    for (let i = a0; i < a1; i++) {
      const e = cnt.get(A[i]);
      if (e) e.ca++; else cnt.set(A[i], { ca: 1, cb: 0, pa: i, pb: -1 });
    }
    for (let j = b0; j < b1; j++) {
      const e = cnt.get(B[j]);
      if (e) { e.cb++; e.pb = j; }
    }
    const cands = [];
    for (let i = a0; i < a1; i++) {
      const e = cnt.get(A[i]);
      if (e.ca === 1 && e.cb === 1) cands.push({ a: i, b: e.pb });
    }
    if (cands.length) {
      const anchors = lis(cands);
      let pa = a0;
      let pb = b0;
      for (const an of anchors) {
        pairs.push([an.a, an.b]);
        if (an.a > pa && an.b > pb) stack.push([pa, an.a, pb, an.b]);
        pa = an.a + 1;
        pb = an.b + 1;
      }
      if (a1 > pa && b1 > pb) stack.push([pa, a1, pb, b1]);
      continue;
    }

    // No anchors: Myers on the lines that occur on both sides.
    const ia = [];
    const ib = [];
    for (let i = a0; i < a1; i++) if (cnt.get(A[i]).cb > 0) ia.push(i);
    for (let j = b0; j < b1; j++) {
      const e = cnt.get(B[j]);
      if (e && e.ca > 0) ib.push(j);
    }
    if (!ia.length || !ib.length) continue;
    const ra = ia.map((i) => A[i]);
    const rb = ib.map((j) => B[j]);
    const n = ra.length + rb.length;
    const res = Diff.diffArrays(ra, rb, { maxEditLength: Math.max(64, Math.min(n, Math.floor(MYERS_BUDGET / n))) });
    if (!res) { simplified = true; continue; }
    let x = 0;
    let y = 0;
    for (const part of res) {
      if (part.added) y += part.count;
      else if (part.removed) x += part.count;
      else for (let k = 0; k < part.count; k++) pairs.push([ia[x++], ib[y++]]);
    }
  }
  pairs.sort((p, q) => p[0] - q[0]);
  return { pairs, simplified };
}

/** Word-level highlights for a modified line pair: [[changed(0|1), text], ...] per side. */
function intraline(l, r, Diff) {
  if (l.length + r.length > INTRALINE_LIMIT) return null;
  const ls = [];
  const rs = [];
  const add = (arr, changed, text) => {
    if (!text) return;
    const last = arr[arr.length - 1];
    if (last && last[0] === changed) last[1] += text; else arr.push([changed, text]);
  };
  for (const part of Diff.diffWordsWithSpace(l, r)) {
    if (part.added) add(rs, 1, part.value);
    else if (part.removed) add(ls, 1, part.value);
    else { add(ls, 0, part.value); add(rs, 0, part.value); }
  }
  return { ls, rs };
}

/**
 * Compare two texts.
 * opts: { ignoreWhitespace: 'none'|'trailing'|'leading-trailing'|'all', ignoreCase, intraline (default true) }
 * Returns { rows, stats, info }. Row: { t: 'eq'|'del'|'add'|'mod', a, b (1-based line numbers, 0 = none),
 * l, r (line texts), ls, rs (intraline segments for 'mod' rows, or null) }.
 */
function compare(textA, textB, opts, Diff) {
  opts = opts || {};
  const A = splitLines(textA);
  const B = splitLines(textB);
  const key = keyFunction(opts);
  const ids = new Map();
  const intern = (line) => {
    const k = key(line);
    let id = ids.get(k);
    if (id === undefined) { id = ids.size; ids.set(k, id); }
    return id;
  };
  const ka = Int32Array.from(A.lines, intern);
  const kb = Int32Array.from(B.lines, intern);
  const { pairs, simplified } = matchSequences(ka, kb, Diff);

  const rows = [];
  const stats = { added: 0, deleted: 0, modified: 0, unchanged: 0 };
  const wantIntra = opts.intraline !== false;
  let pa = 0;
  let pb = 0;
  const flush = (ea, eb) => {
    const nd = ea - pa;
    const na = eb - pb;
    const k = Math.min(nd, na);
    for (let i = 0; i < k; i++) {
      const l = A.lines[pa + i];
      const r = B.lines[pb + i];
      const seg = wantIntra ? intraline(l, r, Diff) : null;
      rows.push({ t: 'mod', a: pa + i + 1, b: pb + i + 1, l, r, ls: seg && seg.ls, rs: seg && seg.rs });
    }
    for (let i = k; i < nd; i++) rows.push({ t: 'del', a: pa + i + 1, b: 0, l: A.lines[pa + i], r: '' });
    for (let i = k; i < na; i++) rows.push({ t: 'add', a: 0, b: pb + i + 1, l: '', r: B.lines[pb + i] });
    stats.modified += k;
    stats.deleted += nd - k;
    stats.added += na - k;
  };
  for (const [ia, ib] of pairs) {
    flush(ia, ib);
    rows.push({ t: 'eq', a: ia + 1, b: ib + 1, l: A.lines[ia], r: B.lines[ib] });
    stats.unchanged++;
    pa = ia + 1;
    pb = ib + 1;
  }
  flush(A.lines.length, B.lines.length);

  const info = {
    linesA: A.lines.length,
    linesB: B.lines.length,
    crlfA: A.crlf,
    crlfB: B.crlf,
    finalNewlineA: A.finalNewline,
    finalNewlineB: B.finalNewline,
    simplified,
    identical: String(textA == null ? '' : textA) === String(textB == null ? '' : textB),
    noLineChanges: stats.added + stats.deleted + stats.modified === 0,
  };
  return { rows, stats, info };
}

/**
 * Unified diff (same layout as jsdiff's createTwoFilesPatch) of the exact texts, built from
 * compare() rows so it matches what the viewer shows. context: lines of context (default 3).
 */
function unifiedPatch(textA, textB, nameA, nameB, Diff, context) {
  context = context === undefined ? 3 : context;
  const res = compare(textA, textB, { intraline: false }, Diff);
  const { info } = res;
  const ops = []; // { op: ' ' | '-' | '+', text, a, b, noNl }
  const lastA = info.linesA;
  const lastB = info.linesB;
  let i = 0;
  const rows = res.rows;
  while (i < rows.length) {
    const row = rows[i];
    if (row.t === 'eq') {
      const aNoNl = row.a === lastA && !info.finalNewlineA;
      const bNoNl = row.b === lastB && !info.finalNewlineB;
      if (aNoNl === bNoNl) ops.push({ op: ' ', text: row.l, a: row.a, b: row.b, noNl: aNoNl });
      else {
        ops.push({ op: '-', text: row.l, a: row.a, b: 0, noNl: aNoNl });
        ops.push({ op: '+', text: row.r, a: 0, b: row.b, noNl: bNoNl });
      }
      i++;
      continue;
    }
    let j = i;
    while (j < rows.length && rows[j].t !== 'eq') j++;
    for (let k = i; k < j; k++) if (rows[k].t !== 'add') ops.push({ op: '-', text: rows[k].l, a: rows[k].a, b: 0, noNl: rows[k].a === lastA && !info.finalNewlineA });
    for (let k = i; k < j; k++) if (rows[k].t !== 'del') ops.push({ op: '+', text: rows[k].r, a: 0, b: rows[k].b, noNl: rows[k].b === lastB && !info.finalNewlineB });
    i = j;
  }

  let out = '===================================================================\n--- ' + nameA + '\n+++ ' + nameB + '\n';
  // Line numbers before each op (old/new) for hunk headers.
  const before = new Array(ops.length);
  let ca = 0;
  let cb = 0;
  for (let k = 0; k < ops.length; k++) {
    before[k] = [ca, cb];
    if (ops[k].op !== '+') ca++;
    if (ops[k].op !== '-') cb++;
  }
  let k = 0;
  while (k < ops.length) {
    while (k < ops.length && ops[k].op === ' ') k++;
    if (k >= ops.length) break;
    let start = Math.max(0, k - context);
    while (start < k && ops[start].op !== ' ') start++;
    let end = k;
    // Extend while the next change is within 2 * context unchanged lines.
    for (;;) {
      while (end < ops.length && ops[end].op !== ' ') end++;
      let run = 0;
      while (end + run < ops.length && ops[end + run].op === ' ') run++;
      if (end + run < ops.length && run <= 2 * context) { end += run; continue; }
      end += Math.min(run, context);
      break;
    }
    let oldLines = 0;
    let newLines = 0;
    let body = '';
    for (let m = start; m < end; m++) {
      const o = ops[m];
      if (o.op !== '+') oldLines++;
      if (o.op !== '-') newLines++;
      body += o.op + o.text + '\n';
      if (o.noNl) body += '\\ No newline at end of file\n';
    }
    const oldStart = oldLines ? before[start][0] + 1 : before[start][0];
    const newStart = newLines ? before[start][1] + 1 : before[start][1];
    out += '@@ -' + oldStart + ',' + oldLines + ' +' + newStart + ',' + newLines + ' @@\n' + body;
    k = end;
  }
  return out;
}

/** Worker / fallback entry point. payload: { op: 'compare' | 'patch', a, b, opts } */
function handle(payload, Diff) {
  if (payload.op === 'patch') {
    return unifiedPatch(payload.a, payload.b, payload.nameA || 'original', payload.nameB || 'modified', Diff, payload.context);
  }
  return compare(payload.a, payload.b, payload.opts, Diff);
}

export { splitLines, keyFunction, matchSequences, intraline, compare, unifiedPatch, handle, INTRALINE_LIMIT };
