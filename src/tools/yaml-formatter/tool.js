// @ts-check
/**
 * YAML Formatter & Validator — UI. Parsing runs in ./worker.js (the YAML library is loaded
 * there, or lazily on the main thread if workers are unavailable), so large documents never
 * block the page. Original actions kept: Paste, Upload (+ drag-and-drop), Format, Validate,
 * YAML → JSON, Indent, Reset (options), Clear, Copy, Download, clickable error/warning list,
 * Ctrl/Cmd+Enter (repeats the last action).
 */
import { createIoWorkspace, standardActions } from '../../templates/io.js';
import { createWorker, TimeoutError } from '../../ui/workers.js';
import { highlightJSON } from '../../ui/highlight.js';
import { h, whenIdle } from '../../ui/dom.js';

const TIMEOUT = 60000;
const MAX_ISSUES = 500;

/**
 * @typedef {{ severity: 'error' | 'warning', code: string, message: string, context: string, line: number, col: number, pos: number, doc: number }} Issue
 */

/** @param {number} n @param {string} word */
function plural(n, word) { return n.toLocaleString() + ' ' + word + (n === 1 ? '' : 's'); }

/** @param {Issue[] | undefined} warnings */
function warnSuffix(warnings) {
  return warnings && warnings.length ? ' \u00b7 ' + plural(warnings.length, 'warning') : '';
}

/** @type {import('../../registry/types.js').ToolModule} */
export default {
  styles: [new URL('./tool.css', import.meta.url)],
  mount(ctx) {
    /** @type {'format' | 'validate' | 'json'} */
    let lastAction = 'format';
    let outputKind = 'yaml';
    let seq = 0;
    /** @type {ReturnType<typeof createIoWorkspace>} */
    let ws;
    const std = standardActions(ctx, () => ws);
    const ACCEPT = '.yaml,.yml,text/*';

    const worker = createWorker(() => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }),
      { fallback: (payload) => import('./core.js').then((m) => m.run(payload)) });
    ctx.onCleanup(() => worker.dispose());
    whenIdle(() => worker.warm());

    const issuesEl = h('div', { id: 'issues', class: 'yaml-issues', hidden: true });

    ws = createIoWorkspace(ctx, {
      input: {
        title: 'Input',
        label: 'YAML input',
        placeholder: 'Type, paste or drop YAML here\u2026\n\n# Comments are kept\nserver:\n    host: example.com\n    ports: [80, 443]\n---\nname: Gr\u00fc\u00dfe \u4e16\u754c',
        accept: ACCEPT,
      },
      output: {
        title: 'Output',
        label: 'Formatted output',
        before: issuesEl,
        download: () => (outputKind === 'json'
          ? { filename: 'converted.json', mime: 'application/json' }
          : { filename: 'formatted.yaml', mime: 'application/yaml' }),
      },
      toolbar: [
        { label: 'Input', items: [std.paste(), std.upload(ACCEPT)] },
        { label: 'Format', items: [
          { type: 'button', id: 'btnFormat', label: 'Format', icon: 'sparkles', variant: 'primary', title: 'Format (Ctrl/\u2318+Enter)', onClick: () => run('format') },
          { type: 'button', id: 'btnValidate', label: 'Validate', icon: 'check', onClick: () => run('validate') },
          { type: 'button', id: 'btnJson', label: 'YAML \u2192 JSON', icon: 'braces', title: 'Convert YAML to JSON', onClick: () => run('json') },
        ] },
        { label: 'Options', items: [
          { type: 'select', id: 'optIndent', label: 'Indent', value: '2', options: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }],
            onChange: () => { if (ws.output.text && lastAction !== 'validate') run(lastAction); } },
        ] },
        { label: 'Reset', items: [
          { type: 'button', id: 'btnReset', label: 'Reset', icon: 'rotate-ccw', title: 'Restore default options', onClick: resetOptions },
          std.clear(() => { seq++; showIssues([], []); }),
        ] },
      ],
    });
    const input = /** @type {import('../../ui/editor.js').Editor} */ (ws.input);
    const indentSel = /** @type {HTMLSelectElement} */ (ws.toolbar.get('optIndent'));
    const indent = () => Number(indentSel.value) || 2;

    /** @param {Issue} issue @param {boolean} multiDoc */
    function where(issue, multiDoc) {
      return 'Line ' + issue.line + ', column ' + issue.col + (multiDoc ? ' (document ' + issue.doc + ')' : '');
    }

    /** @param {Issue[]} errors @param {Issue[]} warnings @param {string} [okText] */
    function showIssues(errors, warnings, okText) {
      issuesEl.textContent = '';
      const all = errors.concat(warnings);
      const multiDoc = all.some((i) => i.doc > 1);
      if (!all.length && !okText) { issuesEl.hidden = true; return; }
      if (okText) issuesEl.append(h('div', { class: 'notice ok' }, okText));
      for (const issue of all.slice(0, MAX_ISSUES)) {
        issuesEl.append(h('button', {
          type: 'button', class: 'notice ' + (issue.severity === 'error' ? 'error' : 'warn'), title: 'Show in the input',
          onClick: () => input.markError(issue.line, issue.pos),
        },
        h('span', { class: 'where' }, (issue.severity === 'error' ? 'Error' : 'Warning') + ' \u00b7 ' + where(issue, multiDoc) + ':'),
        issue.message + (issue.code ? ' [' + issue.code + ']' : ''),
        issue.context ? h('pre', null, issue.context) : null));
      }
      if (all.length > MAX_ISSUES) {
        issuesEl.append(h('div', { class: 'hint' }, 'Showing the first ' + MAX_ISSUES + ' of ' + all.length.toLocaleString() + ' issues.'));
      }
      issuesEl.hidden = false;
    }

    /** @param {'format' | 'validate' | 'json'} action */
    async function run(action) {
      const text = input.value;
      lastAction = action;
      const my = ++seq;
      if (!text.trim()) {
        ws.output.clear();
        showIssues([], []);
        input.clearError();
        ctx.status('error', 'Input is empty. Type or paste some YAML first.');
        return;
      }
      ctx.status('busy', action === 'validate' ? 'Validating\u2026' : action === 'json' ? 'Converting\u2026' : 'Formatting\u2026');
      let res;
      try {
        res = await worker.call({ op: action, text, indent: action === 'validate' ? 2 : indent() }, { timeout: TIMEOUT });
      } catch (e) {
        if (my !== seq) return;
        if (e instanceof TimeoutError) {
          ctx.status('error', 'Stopped after ' + TIMEOUT / 1000 + ' s: the document is too large or complex to process here.');
          return;
        }
        ctx.status('error', /** @type {Error} */ (e).message);
        return;
      }
      if (my !== seq) return;
      if (res.failed) {
        /** @type {Issue[]} */
        const issues = res.failed.issues || [];
        ws.output.clear();
        showIssues(issues, []);
        const first = issues[0];
        if (first) input.markError(first.line, first.pos);
        else input.clearError();
        ctx.status('error', (issues.length ? 'Invalid YAML: ' : '') + res.failed.message);
        return;
      }
      input.clearError();
      if (action === 'validate') {
        if (res.valid) {
          showIssues([], res.warnings, 'Valid YAML: ' + plural(res.docs, 'document') + (res.warnings.length ? ', with ' + plural(res.warnings.length, 'warning') : ', no errors or warnings'));
          ctx.status('ok', 'Valid YAML (' + plural(res.docs, 'document') + ')' + warnSuffix(res.warnings));
        } else {
          showIssues(res.errors, res.warnings);
          const first = res.errors[0];
          input.markError(first.line, first.pos);
          ctx.status('error', 'Invalid YAML: ' + plural(res.errors.length, 'error') + ' \u2014 first: ' + first.message + ' (line ' + first.line + ', column ' + first.col + ')');
        }
        return;
      }
      showIssues([], res.warnings || []);
      if (action === 'json') {
        outputKind = 'json';
        ws.output.set(res.text, highlightJSON);
        ctx.status('ok', 'Converted to JSON' + (res.notes.length ? ' \u00b7 ' + res.notes.join(' \u00b7 ') : '') + warnSuffix(res.warnings));
      } else {
        outputKind = 'yaml';
        ws.output.set(res.text, null);
        ctx.status('ok', res.docs ? 'Formatted ' + plural(res.docs, 'document') + ' with ' + indent() + '-space indentation' + warnSuffix(res.warnings)
          : 'No documents, only comments: kept as they are');
      }
    }

    function resetOptions() {
      indentSel.value = '2';
      ctx.status('', 'Options reset to defaults');
    }

    ctx.onPrimaryShortcut(() => run(lastAction));
  },
};
