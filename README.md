<div align="center">

# ⚡ InstantKit

**Fast, private developer utilities that run entirely in your browser.**

Format, validate, encode, decode, generate and compare without uploading anything.

![Tools](https://img.shields.io/badge/tools-15-2563eb)
![Initial JS](https://img.shields.io/badge/initial%20JS-17.5%20KB%20gzip-1b7a3a)
![Lighthouse](https://img.shields.io/badge/Lighthouse%20a11y-100-1b7a3a)
![WCAG](https://img.shields.io/badge/WCAG%202.2-AA-1b7a3a)
![Backend](https://img.shields.io/badge/backend-none-6b7785)
![Framework](https://img.shields.io/badge/framework-vanilla%20ES%20modules-6b7785)

[Tools](#-tools) · [Quick start](#-quick-start) · [Deploy](#-deploy) · [Architecture](#-architecture) · [Add a tool](#-add-a-tool) · [Quality](#-quality-gates) · [FAQ](#-faq)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/after/tools-1440-dark.png">
  <img alt="InstantKit home page: searchable, categorized tool directory" src="docs/screenshots/after/tools-1440-light.png" width="900">
</picture>

</div>

---

## 🔒 Privacy first

| | |
|---|---|
| 🖥️ **100% client-side** | No backend, database, API calls or analytics. |
| 🚫 **Nothing leaves the page** | The Content Security Policy sets `connect-src 'none'`, so the browser itself blocks every network request. |
| 💾 **Nothing sensitive is stored** | Only UI preferences are saved (theme, layout, favorites). Inputs, JWTs, files and outputs never are. |
| ✈️ **Works offline** | Once a tool has loaded it keeps working without a connection. Every e2e test runs offline to prove it. |
| 🛡️ **Never executes your code** | JavaScript, HTML and SQL are only formatted, never run. Regexes run in a worker that is terminated on timeout. |

---

## 🧰 Tools

> Click a tool to see what it does.

### Developer Tools

<details>
<summary><b>{ } JSON Formatter</b>: validate, beautify, minify, convert</summary>

- Validates JSON and reports errors with line and column, marked in the gutter.
- Beautify (2, 4 or 8 spaces) or minify, keeping number precision exactly (`4500.00`, `9007199254740993`).
- Converts to **CSV** (RFC 4180, UTF-8 BOM on download), **XML** or **YAML**.
- Paste, upload, drag and drop, copy, download, and <kbd>Ctrl</kbd>+<kbd>Enter</kbd>.

`json-formatter.html`
</details>

<details>
<summary><b>🗄️ SQL Formatter</b>: many dialects, configurable style</summary>

- 20 dialects: Standard SQL, MySQL, MariaDB, PostgreSQL, T-SQL, PL/SQL, SQLite, BigQuery, Snowflake, Redshift, Spark, Trino/Presto, DuckDB and more.
- Keyword case and indentation are configurable.
- Runs in a Web Worker, so large scripts don't freeze the page.

`sql-formatter.html`
</details>

<details>
<summary><b>📄 HTML Formatter</b>: beautify or minify</summary>

- Beautifies, including embedded `<style>` and `<script>`.
- Options for indentation, line wrapping, indenting `<head>`/`<body>` and removing comments when minifying.
- Markup is never rendered or executed.

`html-formatter.html`
</details>

<details>
<summary><b>🎨 CSS Formatter</b>: beautify or minify</summary>

- Beautify with configurable indentation; minify with a safe tokenizer that keeps strings and `calc()` intact.
- Optionally keeps `/*! licence */` comments when minifying.

`css-formatter.html`
</details>

<details>
<summary><b>📜 JavaScript Formatter</b>: beautify or minify, never executed</summary>

- Beautify with js-beautify; minify with Terser (compress, mangle, module mode).
- Two workers, so a long minify never blocks beautifying.

`js-formatter.html`
</details>

<details>
<summary><b>📋 YAML Formatter & Validator</b>: comments kept</summary>

- Formats YAML while keeping comments, lists every syntax error, and converts to JSON.

`yaml-formatter.html`
</details>

<details>
<summary><b>.* Regex Tester</b>: live matches, groups, replace</summary>

- All JavaScript flags (`g i m s u v y d`), live match highlighting, numbered and named groups, and replace preview.
- Catastrophic patterns such as `(a+)+$` are stopped by a worker timeout instead of freezing the tab.

`regex-tester.html`
</details>

<details>
<summary><b>± Code Difference Checker</b>: side-by-side diff</summary>

- Side-by-side or unified view, ignore whitespace or case, synchronized scrolling.
- Copy or download a `.diff`; large inputs are compared in a worker.

`diff-checker.html`
</details>

### Encoders & Converters

<details>
<summary><b>🔢 Base64 Encoder / Decoder</b>: Unicode-safe</summary>

- Encodes UTF-8 text (Arabic, CJK, emoji) as Base64 or Base64URL, with padding and wrapping options.

`base64.html`
</details>

<details>
<summary><b>🔗 URL Encoder / Decoder</b>: components and full URLs</summary>

- Percent-encode or decode a component or a full URL, and inspect a URL's parts and query parameters.

`url-encoder.html`
</details>

<details>
<summary><b>🔑 JWT Decoder</b>: decode only, clearly labelled</summary>

- Decodes the header, the payload, and the `exp`, `iat` and `nbf` times.
- ⚠️ **Signatures are NOT verified.** The page says so permanently, and tokens are never stored.

`jwt-decoder.html`
</details>

<details>
<summary><b>🕒 Unix Timestamp Converter</b>: any time zone</summary>

- Converts seconds, milliseconds, microseconds or nanoseconds to dates and back, live as you type, in any IANA time zone.

`timestamp-converter.html`
</details>

### Generators

<details>
<summary><b>🆔 UUID Generator</b>: v4 and v7, in bulk</summary>

- Generates random v4 or time-ordered v7 UUIDs, one or thousands, with formatting options.

`uuid-generator.html`
</details>

<details>
<summary><b># Hash Generator</b>: MD5 and SHA-256, text or files</summary>

- Hashes text or files of any size, with progress and a compare-hash field.
- ⚠️ MD5 is labelled **unsuitable for security**.

`hash-generator.html`
</details>

<details>
<summary><b>📅 Cron Expression Generator</b>: plain English and next runs</summary>

- Build expressions visually, read them in plain English, and see the next runs in any time zone.

`cron-generator.html`
</details>

---

## ✨ Platform features

<table>
<tr>
<td width="50%">

**Navigation**
- All Tools home page with search and category chips
- <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd> global search; <kbd>/</kbd> focuses the home search
- Favorites ⭐ and Recently used
- Collapsible sidebar, icon rail, mobile drawer
- Client-side navigation with no page reloads

</td>
<td width="50%">

**Workspace**
- Vertical toolbar between input and output (default) or horizontal toolbar
- Switching layout keeps all your input and options
- Resizable panels (mouse or keyboard), remembered
- Focus Mode (<kbd>Esc</kbd> exits)
- Light, dark or system theme with no flash on load

</td>
</tr>
</table>

<details>
<summary>📸 More screenshots</summary>

| Vertical toolbar (default) | Horizontal toolbar |
|---|---|
| <img src="docs/screenshots/after/index-1440-light.png" width="420"> | <img src="docs/screenshots/after/json-horizontal-1440-light.png" width="420"> |

| Global search (<kbd>Ctrl</kbd>+<kbd>K</kbd>) | Icon rail |
|---|---|
| <img src="docs/screenshots/after/palette-1440-light.png" width="420"> | <img src="docs/screenshots/after/sidebar-rail-1440-light.png" width="420"> |

| Dark theme | Mobile | Mobile drawer |
|---|---|---|
| <img src="docs/screenshots/after/regex-tester-1440-dark.png" width="300"> | <img src="docs/screenshots/after/index-390-light.png" width="160"> | <img src="docs/screenshots/after/drawer-390-light.png" width="160"> |

The Phase 1 "before" screenshots are in [`docs/screenshots/before/`](docs/screenshots/before/).
</details>

---

## 🚀 Quick start

The site is plain static files. **No install is needed to run it**: the libraries are already bundled in `vendor/`.

```bash
git clone https://github.com/mustufaahmed/InstantKit.git
cd InstantKit
npx serve .            # or any static server: Laragon, python -m http.server, nginx…
```

Open `http://localhost:3000`.

> [!NOTE]
> Use an `http(s)://` server. Opening `index.html` from disk (`file://`) does not work, because browsers do not load ES modules from `file://`.

<details>
<summary><b>🛠️ Development setup (tests and production build)</b></summary>

Requires **Node.js 20+** and a Chromium browser (Edge or Chrome) for the browser tests. No browser download is needed.

```bash
npm ci                 # dev tools only: esbuild, eslint, playwright-core, axe-core…
npm run build          # production build into dist/
npm run verify         # everything: validate, lint, types, unit, build, e2e, a11y, visual, scale, perf
```

| Command | What it does |
|---|---|
| `npm run routes` | Regenerates the route pages (`*.html`) from the registry |
| `npm run validate` | Checks the tool registry |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript `checkJs` |
| `npm test` | Unit tests (`node --test`) |
| `npm run build` | Production build → `dist/` (fails above the 100 KB initial-JS budget) |
| `npm run test:e2e` | Browser tests, run offline (`E2E_TARGET=dist` or `BASE_URL=…` to retarget) |
| `npm run test:a11y` | axe-core WCAG 2.2 AA checks |
| `npm run test:visual` | Screenshot comparison at 7 widths and 3 zoom levels, plus overlap and overflow checks |
| `npm run test:perf` | Load, navigation and search timings plus Lighthouse → `docs/reports/` |
| `npm run test:scale` | Shell with 100, 250, 500 and 1,000 simulated tools |
| `npm run new-tool` | Scaffolds a new tool |
| `npm run vendor` | Rebuilds the bundled libraries in `vendor/` |

</details>

---

## 🌐 Deploy

<details>
<summary><b>Option A: GitHub Pages, no build (simplest)</b></summary>

1. Push the repository.
2. **Settings → Pages → Deploy from a branch** → choose the branch and `/ (root)`.

The source runs as-is. Files are not minified, so loading is a little slower than option B.
</details>

<details>
<summary><b>Option B: production build (recommended)</b></summary>

`npm run build` writes `dist/` with:

- code splitting, so the shell is the only JavaScript loaded up front (**17.5 KB gzip**);
- content-hashed files and precompressed `.br` / `.gz` copies;
- `.htaccess` (Apache) and `_headers` (Netlify / Cloudflare Pages) with CSP and cache headers;
- `sitemap.xml`, when you set `SITE_URL=https://your.domain`.

Deploy the `dist/` folder to any static host. For GitHub Pages, build in a GitHub Actions workflow and publish `dist/` as the Pages artifact. `node_modules` is installed on the CI runner, never committed.
</details>

> [!IMPORTANT]
> GitHub Pages ignores `.htaccess`, so custom cache headers do not apply there. The security policy still does: every page carries its CSP in a `<meta>` tag.

---

## 🏗️ Architecture

```mermaid
flowchart LR
    R["📇 Tool registry<br/>src/registry/tools.js"] --> S["🧭 Sidebar"]
    R --> H["🏠 Home + search"]
    R --> P["🔀 Routes + pages"]
    R --> F["⭐ Favorites / recents"]
    R --> M["🗺️ Sitemap"]
    P --> T["🧩 Tool module<br/>(lazy import)"]
    T --> W["📐 Workspace template<br/>io · compare · generator<br/>calculator · file · visual"]
    T --> C["⚙️ core.js<br/>pure logic"]
    C --> K["🧵 Web Worker<br/>(heavy work, timeout)"]
```

- **One registry entry per tool.** Navigation, search, routes, breadcrumbs, related tools and the sitemap are all generated from it. It is validated in tests and at build time: duplicate ids, unknown categories, missing modules.
- **One persistent shell.** The header, sidebar and status bar stay mounted, and only the main view changes.
- **Real static routes.** Each tool is `<slug>.html`, so direct links and refreshes work on any static host. Old URLs still work, and `tools.html` redirects to the home page.
- **Lazy everything.** Tool code, libraries, workers and tool CSS load only when needed.

<details>
<summary>📁 Project structure</summary>

```text
src/
  app/          shell, router, home, search, preferences, global search, tool host
  registry/     tool registry, templates, validation, types
  config/       site settings, categories, breakpoints
  templates/    workspace templates (io, compare, generator, calculator, file, visual)
  ui/           components, toolbar, editor, workers, icons
  styles/       design tokens + component, shell and workspace CSS
  tools/<id>/   tool.js · core.js · core.test.js · worker.js · tool.css · e2e.mjs
vendor/         locally bundled third-party libraries (+ licences)
scripts/        build, routes, validate, scaffold, icons, vendor, screenshots
tests/          e2e, a11y, visual, perf, scale
docs/           screenshots and measurement reports
```
</details>

The reasons behind these choices are recorded in [`decisions.md`](decisions.md).

---

## ➕ Add a tool

```bash
npm run new-tool -- --id word-counter --name "Word Counter" --category text --template io
```

1. Paste the printed entry into `src/registry/tools.js`.
2. Write the logic in `src/tools/word-counter/core.js` and the UI in `tool.js`.
3. Run `npm run routes && npm run validate && npm test && node tests/e2e/run.mjs word`.
4. Set `enabled: true` when it is finished.

You do not edit the sidebar, home page, search or routes; they come from the registry. The full guide, with the template APIs, rules and a checklist, is [`TOOL_DEVELOPMENT_GUIDE.md`](TOOL_DEVELOPMENT_GUIDE.md).

<details>
<summary>📂 Categories ready for new tools</summary>

| Category | Tools today |
|---|---|
| Developer Tools | 8 |
| Encoders & Converters | 4 |
| Generators | 3 |
| Text Tools | — |
| Image & Design | — |
| Files & Documents | — |
| Calculators | — |
| Security Tools | — |
| General Utilities | — |

Empty categories are hidden automatically until a tool is added.
</details>

---

## ✅ Quality gates

Last full run: **18 December 2026**, headless Microsoft Edge, Windows 11.

| Check | Result |
|---|---|
| Unit tests | **198 / 198** |
| E2E (dev source, production build, `http://` origin) | **22 / 22** on each target; one CSS-formatter test was flaky on a later dev run and its wait was tightened |
| Accessibility (axe-core, WCAG 2.2 AA, light + dark, 11 UI states) | **43 / 43** |
| Visual regression + layout checks (47 states, 7 widths, zoom 125/150/200%) | **47 / 47** |
| Scale: 1,000 tools | search ≤ 3 ms · home DOM ~1,700 nodes |
| Initial JavaScript | **17.5 KB gzip** (budget 100 KB) |
| Cached tool navigation (median) | **~35 ms** (target < 50 ms) |
| Layout shift (CLS) | **0** |
| Lighthouse (home, JSON Formatter) | Performance 94–100 · Accessibility 100 · Best practices 100 |

<details>
<summary>Notes on the measurements</summary>

- The detailed reports are in [`docs/reports/`](docs/reports/).
- The perf runs used a local server with no network latency; mobile numbers use 4× CPU throttling.
- Cold-load times varied by up to ±50% between runs on the test machine.
- Lighthouse SEO shows 91 only because its `robots.txt` check is blocked by the site's own CSP (`connect-src 'none'`). The file itself is valid.
- One CSS-formatter e2e scenario had a timing race in the test, not the tool. It was fixed by waiting for the real result.
</details>

---

## ❓ FAQ

<details>
<summary><b>Is my data sent anywhere?</b></summary>

No. There is no server-side processing, and the Content Security Policy blocks all outgoing requests (`connect-src 'none'`). The automated tests fail if any page makes an external request.
</details>

<details>
<summary><b>Does the JWT decoder verify signatures?</b></summary>

No, and the tool says so on screen. Decoding shows what a token *claims*; verify signatures on your server with the issuer's key.
</details>

<details>
<summary><b>Why is MD5 offered at all?</b></summary>

For checksums and legacy systems. It is labelled as unsuitable for passwords or security.
</details>

<details>
<summary><b>Do I need <code>node_modules</code> to run or deploy it?</b></summary>

No. Runtime libraries are pre-bundled in `vendor/`. `npm ci` is only for development: tests and the production build.
</details>

<details>
<summary><b>Can I rebrand it?</b></summary>

Yes. The name, tagline and privacy text live in [`src/config/site.js`](src/config/site.js), and colours live in [`src/styles/tokens.css`](src/styles/tokens.css).
</details>

---

<div align="center">

Third-party licences: [`vendor/licenses/`](vendor/licenses/) · Icons: [Lucide](https://lucide.dev) (ISC)

</div>
