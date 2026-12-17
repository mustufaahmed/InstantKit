# Tool Development Guide

How to add a tool to the Developer Tools platform. Each tool is one folder and one registry
entry. The shell, navigation, home page, search, routes, favorites, recents, layouts,
preferences and sitemap all come from the registry. You do not edit any of them.

Read [decisions.md](decisions.md) for why things work this way.

---

## 1. Quick start

```bash
npm run new-tool -- --id word-counter --name "Word Counter" --category text --template io
npm run routes                  # regenerate the static route pages (word-counter.html)
npm run validate                # registry + module checks
npm test                        # unit tests (includes src/tools/word-counter/core.test.js)
node tests/e2e/run.mjs word     # browser scenario + generic layout/theme/responsive checks
```

The scaffold creates the folder with working stubs and prints the registry entry to paste
into [src/registry/tools.js](src/registry/tools.js). New entries start with `enabled: false`.
Set `enabled: true` only when the tool is finished and tested. Disabled tools are not
routed, listed or built.

## 2. Folder layout

```
src/tools/<id>/
  tool.js         UI: export default { mount(ctx), styles? }     (required)
  core.js         pure processing logic, no DOM; runs in Node and in workers
  core.test.js    node:test unit tests for core.js
  worker.js       optional: heavy work off the main thread (serveWorker)
  tool.css        optional: styles scoped to [data-tool="<id>"]
  e2e.mjs         browser scenario (required for enabled tools)
```

Keep logic in `core.js`. It must not touch the DOM, so it can be unit-tested in Node and
reused in a worker. `tool.js` wires `core.js` into a workspace template.

## 3. Registry entry

```js
{
  id: 'word-counter',            // unique, immutable, kebab-case. Preferences are keyed by it.
  name: 'Word Counter',
  slug: 'word-counter',          // URL: /word-counter.html. Never change a published slug;
                                 // add the old one to legacyPaths instead.
  category: 'text',              // one of src/config/categories.js
  icon: 'case-sensitive',        // a name in src/ui/icons.generated.js (see §9 to add one)
  order: 40,                     // position inside the category
  description: 'Count words, characters, sentences and reading time.',  // one sentence
  keywords: ['words', 'characters', 'count'],
  aliases: ['character counter', 'letter count'],
  template: 'io',                // io | compare | generator | calculator | file | visual
  layouts: ['vertical', 'horizontal'], defaultLayout: 'vertical',
  capabilities: { upload: true, download: true, copy: true, worker: false, shortcut: true },
  legacyPaths: [],               // old URLs that must keep working
  enabled: true,
  load: () => import('../tools/word-counter/tool.js'),   // lazy; never import tools eagerly
}
```

`npm run validate`, the unit tests and the build all reject an invalid registry. Each of
these is an error:

- a duplicate id, slug or route, or an alias that clashes with another route;
- an unknown category, template, icon or layout;
- a `defaultLayout` that is not in `layouts`;
- a missing `tool.js`, or a `tool.js` without a default `mount`.

## 4. The tool module

```js
// @ts-check
/** @type {import('../../registry/types.js').ToolModule} */
export default {
  styles: [new URL('./tool.css', import.meta.url)],   // optional
  mount(ctx) {
    // Build the UI with a template (§5) and wire up core.js.
    // Return { unmount() } only if cleanup is not covered by ctx.signal / ctx.onCleanup.
  },
};
```

`ctx` ([src/registry/types.js](src/registry/types.js)):

| Field | Use |
|---|---|
| `entry` | The registry entry. |
| `root` | Element to render into. Templates use it for you. |
| `signal` | Aborted on unmount. Pass it to every `addEventListener(…, { signal })`. |
| `onCleanup(fn)` | Runs on unmount. Use it for workers (`w.dispose()`), timers and object URLs. |
| `status(kind, msg)` | Status bar message. `kind` is `''`, `'ok'`, `'error'` or `'busy'`. Errors must say what went wrong and what to do. |
| `onPrimaryShortcut(fn)` | Ctrl/Cmd+Enter runs the primary action. |
| `onLayoutChange(cb)`, `layout()` | Effective layout. Templates handle this; tools rarely need it. |
| `panels` | Persisted panel sizes. The workspace handles this. |

Rules:

- **State lives in the DOM controls** that the template creates. A layout or theme switch
  only changes attributes and never re-creates controls, so nothing is lost. Do not
  re-render the workspace in response to a layout change.
- **Never persist tool input or output**: no localStorage, sessionStorage, IndexedDB or
  cookies. Never persist JWTs, passwords, keys, source code, files or generated secrets.
  Only the shell stores preferences.
- **Never execute user input.** This rules out `eval`, `new Function`, `setTimeout(string)`,
  `<script>` injection, and `innerHTML` with unescaped user text. Highlighters must escape
  text with `escapeHtml` first. ESLint and the CSP enforce this.
- **No network.** No `fetch`, XHR, WebSocket or beacons. `connect-src 'none'` blocks them,
  and the e2e runner fails a scenario on any external request.
- **Libraries** are local ESM bundles in `vendor/`, loaded with `await import('../../../vendor/x.js')`
  inside the worker or on first use, never at module top level for big libraries.
  Add a library in [scripts/build-vendor.mjs](scripts/build-vendor.mjs), with its licence.
- **Ids**: give the main controls stable ids (`btnBeautify`, `indent`, `#inputEditor textarea`).
  Tests and the e2e harness use them. One tool is mounted at a time, so ids only need to be
  unique within the tool.
- **Accessibility**: every control has a visible label or `aria-label`. Results that update
  live go in an `aria-live="polite"` region (the calculator result body already is one).
  Do not use colour as the only signal.
- **Large data**: keep the UI responsive. Process big inputs in a worker. Outputs over
  `PREVIEW_LIMIT` (200 KB) are previewed by the io template, and Download still gives the
  full text.

## 5. Templates

Pick the template that matches the interaction, not the look. All templates are built on
`createWorkspace` ([src/templates/workspace.js](src/templates/workspace.js)). It handles:

- layout switching;
- the responsive and container-aware stacked fallback;
- the resizable, persisted and keyboard-accessible panel splitter;
- Focus Mode.

| Template | File | For | Layouts |
|---|---|---|---|
| `io` | `templates/io.js` | formatters, encoders, validators | vertical toolbar (default), horizontal |
| `compare` | `templates/compare.js` | diff, comparisons | horizontal |
| `generator` | `templates/generator.js` | UUID, hash, cron, password | settings \| result |
| `calculator` | `templates/calculator.js` | instant calculators, converters | form \| result (live) |
| `file` | `templates/file.js` | local file processing | files + options \| results |
| `visual` | `templates/visual.js` | image/colour/QR tools | controls \| preview |

### io

```js
import { createIoWorkspace, standardActions } from '../../templates/io.js';
let ws;
const std = standardActions(ctx, () => ws);        // Paste / Upload / Clear with standard ids
ws = createIoWorkspace(ctx, {
  input:  { title: 'SQL Input', label: 'SQL input', placeholder: '…', accept: '.sql,text/plain',
            onInput: (v) => {}, onFile: (text, file) => {}, before: optionalNode, headActions: [] },
  output: { title: 'Output', label: 'Output', copy: true,
            download: () => ({ filename: 'formatted.sql', mime: 'application/sql' }) },
  toolbar: [                                        // ONE configuration for both orientations
    { label: 'Input', items: [std.paste(), std.upload('.sql,text/plain')] },
    { label: 'Format', items: [
      { type: 'button', id: 'btnFormat', label: 'Format', icon: 'sparkles', variant: 'primary', onClick: run },
      { type: 'select', id: 'dialect', label: 'Dialect', value: 'sql', options: [{ value: 'sql', label: 'Standard SQL' }] },
      { type: 'checkbox', id: 'uppercase', label: 'Uppercase keywords', checked: true },
    ] },
    { label: 'Reset', items: [std.clear()] },
  ],
});
ws.input.value;                 // input text (ws.input is null when input.body replaced the editor)
ws.input.markError(line, pos);  ws.input.clearError();  ws.input.setHighlighter(fn);
ws.output.set(text, highlighterOrNull);  ws.output.text;  ws.output.clear();  ws.output.setTitle('…');
ws.toolbar.get('dialect').value;
ws.setInput(text);  ws.loadFile(file);
```

Ids: `#inputEditor`, `#outputEditor` (editor hosts; the textarea is inside), `#inputMeta`,
`#outputMeta`, `#outputTitle`, `#btnCopy`, `#btnDownload`, `#btnPaste`, `#btnUpload`,
`#btnClear`. For a custom output (tables, decoded sections), pass `output.body: element`.

### compare

`createCompareWorkspace(ctx, { a: {title, id}, b: {title, id}, toolbar, result: {title, id, body}, onInput })`
returns `{ a, b, result, resultMeta, setSyncScroll(on), toolbar }`. Here `a.editor` and
`b.editor` are editors, and `a.set(text)` sets the text and updates the meta.

### generator / calculator / visual

These take panel content as DOM nodes and return the panel bodies:

```js
const g = createGeneratorWorkspace(ctx, {
  settings: { title: 'Options', content: [field(...), ...], actions: [] },
  result:   { title: 'Result', content: [...], actions: [copyButton], flush: false },
});   // → { settingsBody, resultBody, resultMeta, ... }
const c = createCalculatorWorkspace(ctx, { form: { title, content }, result: { title, content } });
```

Calculators update on every input, with no submit button. Generators may have a primary
Generate button; register it with `ctx.onPrimaryShortcut`.

### file

`createFileWorkspace(ctx, { accept, multiple, maxFileBytes, maxTotalBytes, options, toolbar, resultTitle, onFilesChange })`
provides the picker, drag-and-drop, the file list with sizes, limits, progress with Cancel,
and the result area. Files are read locally with `File` APIs and never uploaded.

## 6. UI kit

- [src/ui/dom.js](src/ui/dom.js) provides:
  - `h(tag, attrs, ...children)`: creates an element; attrs support `class`, `style` objects, `on*` handlers, booleans and `dataset`;
  - `icon(name)`;
  - `escapeHtml`;
  - `whenIdle`.
- [src/ui/components.js](src/ui/components.js) provides:
  - `button({label, id, icon, variant, size, onClick})`, `iconButton`;
  - `select`, `checkbox`, `field({label, for, hint}, control)`;
  - `notice(kind, content)`, `tabs`, `kvTable(rows)`;
  - `dropzone`, `fileInfo`, `progress`, `emptyState`, `loading`.
- [src/ui/toolbar.js](src/ui/toolbar.js): items are `button`, `select`, `checkbox` or `custom`.
- [src/ui/editor.js](src/ui/editor.js) provides:
  - `createEditor(host, {label, placeholder, readOnly, highlight, onInput, signal})`. The editor has a line-number gutter, error markers and optional highlighting, and follows the editor preferences (font size, wrap, line numbers);
  - `textMeta(text)`.
- [src/ui/io.js](src/ui/io.js): `copyText`, `readClipboard`, `downloadFile(data, name, mime)`, `readFileText`, `pickFiles`, `onFileDrop`.
- [src/ui/workers.js](src/ui/workers.js): see below.

Use the design tokens in [src/styles/tokens.css](src/styles/tokens.css): `--space-*`, `--radius*`,
`--text-*`, colours such as `--fg`, `--muted`, `--border`, `--accent`, `--ok`, `--err` and `--warn`, and
`--font-mono`. Never hard-code colours. Both themes must work.

### Workers

```js
// tool.js
import { createWorker } from '../../ui/workers.js';
const worker = createWorker(() => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }),
  { fallback: (payload) => import('./core.js').then((m) => m.process(payload)) });
ctx.onCleanup(() => worker.dispose());
whenIdle(() => worker.warm());
const result = await worker.call(payload, { timeout: 10000, onProgress });

// worker.js
import { serveWorker } from '../../ui/workers.js';
import { process } from './core.js';
serveWorker((payload, progress) => process(payload));
```

Write the worker URL exactly as `new URL('./<file>.js', import.meta.url)`, inline in the
`new Worker(...)` call. The production build detects this pattern and bundles the worker.
On a timeout the worker is terminated, which is the only way to stop runaway work such as
catastrophic regex backtracking. Catch `TimeoutError` and explain it to the user.

### Styles

Put `tool.css` next to `tool.js`, prefix every selector with `[data-tool="<id>"]`, and list
it in `styles`. Prefer the shared components; most tools need no CSS.

## 7. Tests

**Unit** (`core.test.js`, run by `npm test`):

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { process } from './core.js';
test('formats …', () => { assert.equal(process('…'), '…'); });
```

Cover correct output, invalid input, empty input, Unicode (Arabic, CJK, emoji), large input
and edge cases.

**E2E** (`e2e.mjs`, run by `node tests/e2e/run.mjs <id-prefix>`):

```js
import { expect, fill, click, out, status, waitStatus } from '../../../tests/e2e/helpers.mjs';
export default async function (page, { base, context, entry }) {
  await fill(page, '#inputEditor textarea', 'select 1');
  await click(page, '#btnFormat');
  expect(await out(page), 'SELECT\n  1');
}
```

The runner:

1. opens the tool page and waits for it to idle;
2. goes **offline**;
3. runs your scenario;
4. runs the generic checks:
   - every supported layout switch keeps all control values;
   - the layout reset works;
   - a dark/system theme switch keeps state;
   - there is no horizontal overflow at 390 and 320 px, and the workspace stacks there.

It fails on console errors, page errors, HTTP errors and any external request.

## 8. Checklist before `enabled: true`

- [ ] Logic is in `core.js`, with unit tests for valid, invalid, empty, Unicode and large input.
- [ ] It uses a template and the shared toolbar/components, with no bespoke layout.
- [ ] Ctrl/Cmd+Enter runs the primary action (if it has one).
- [ ] Every error message says what went wrong and how to fix it. There are no silent failures.
- [ ] Heavy work runs in a worker with a timeout. The UI stays responsive with 5 MB input.
- [ ] Nothing is persisted, executed or sent over the network.
- [ ] Copy and Download work. Downloads have sensible names and MIME types.
- [ ] Keyboard only: every control is reachable and has a visible focus state.
- [ ] Light and dark themes work, at 1440, 1024, 768, 390 and 320 px.
- [ ] `npm run validate && npm test && node tests/e2e/run.mjs <id>` pass, and `npm run build` stays within budget.
- [ ] If an icon was added, run `npm run icons`. Run `npm run routes`.

## 9. Icons

Icons are a curated subset of Lucide (ISC), inlined into
[src/ui/icons.generated.js](src/ui/icons.generated.js). To add one, add its name to the
list in [scripts/gen-icons.mjs](scripts/gen-icons.mjs) and run `npm run icons`.
