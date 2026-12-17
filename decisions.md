# Technical decisions: Developer Tools platform

This file records the platform's technical decisions and the reasons for them. It covers
Phase 2, when the separate tool pages became one extensible SPA. Phase 1 decisions that
Phase 2 replaced are listed at the end.

Everything runs in the browser. There is no backend, database, external API, CDN,
authentication or analytics. Tool inputs and files never leave the page.

**Assumption.** The Phase 2 brief referred to "design concepts", but none were supplied and
none exist in the repository. The written brief is the design direction:

- compact header, categorized sidebar, All Tools landing page;
- Layout A (vertical toolbar) as the default, Layout B (horizontal toolbar) as the option.

The visual style follows the original JSON Formatter, extended into design tokens.

## Architecture

| # | Decision | Why |
|---|----------|-----|
| A1 | **One persistent SPA shell** (header, sidebar, status bar) built once by `src/app/shell.js`. Only the main view changes on navigation. | Navigation takes no reloads and keeps the sidebar and its scroll position. Tool switches render in tens of milliseconds (see the perf report). |
| A2 | **Every route is a real static HTML file** generated from the registry: `index.html`, `<slug>.html`, and aliases such as `tools.html`. In-app links use the History API. | Direct links, refreshes and old bookmarks work on any static host without rewrite rules. Phase 1 URLs (`base64.html` and the rest) are unchanged. `tools.html` is canonicalised to the home page with `replaceState`. |
| A3 | **Vanilla ES modules, no framework.** Development serves `src/` unbundled. Production is bundled with esbuild. | This keeps the existing stack ("no unnecessary framework migration"). Shell, home, search and router together are 17.5 KB gzip. |
| A4 | **The central tool registry** (`src/registry/tools.js`) is the single source of truth. Sidebar, home, search, routes, breadcrumbs, favorites, recents, related tools, route pages and sitemap are all derived from it. Each entry is metadata plus a lazy `load: () => import(...)`. | Adding a tool means one folder and one entry. No shared file changes. Tool code is never imported eagerly. |
| A5 | **The registry is validated** by `src/registry/validate.js`, through unit tests, `npm run validate` and the build. It checks duplicate ids, slugs and routes; unknown categories, icons, templates and layouts; reserved slugs; missing modules and scenarios; and loaders that import the wrong folder. | Errors surface before deploy. The build fails on any error. |
| A6 | **9 permanent categories** are configured centrally in `src/config/categories.js`. Categories without enabled tools are hidden everywhere. | Matches the brief. Today only 3 categories have tools; the other 6 appear when tools are added. |
| A7 | **Tool module contract**: `export default { mount(ctx), styles? }`. `ctx` provides `root`, `signal` (aborted on unmount), `onCleanup`, `status`, `onPrimaryShortcut` and `panels`. | Tools cannot leak listeners, workers or timers across navigations. The host owns lifecycle, loading, errors and retry. |
| A8 | **Six workspace templates**: io, compare, generator, calculator, file and visual. All are built on one `createWorkspace` that handles layouts, the resizer, stacking and Focus Mode. | Consistent tools; new tools only write domain logic and controls. |
| A9 | **One toolbar component, one action configuration.** Orientation (vertical or horizontal) is a data attribute plus CSS grid areas. Switching layout never re-creates controls. | Layout switches keep all state, including editor content, selections and options. This is verified for every tool by the generic e2e checks. |
| A10 | **Layout resolution**: per-tool preference > global toolbar preference > tool default > responsive fallback. The fallback is container-aware (a ResizeObserver on the tool body): vertical needs at least 860px, below 640px panels stack, and non-io templates stack below 720px. | Matches the brief's priority order. The fallback reacts to the actual space, including the sidebar and zoom, not just the window width. |
| A11 | **Preferences** live in one validated JSON object in localStorage (`devtools:prefs:v1`). An inline boot script applies theme, sidebar and editor settings before first paint. | No theme flash and no layout shift. Corrupted or hostile values fall back to defaults field by field. When storage is blocked, preferences last for the visit only. |
| A12 | **Sensitive data is never persisted.** Only UI preferences are stored: theme, layouts, sidebar, editor settings, panel sizes, favorites and recents. | Requirement. Unit tests and the preferences e2e scenario check that stored data contains preference keys only. |
| A13 | **Search** uses an index of pre-normalised strings built once: accents and Arabic letter variants are folded, and every query word must match. Ties sort with a plain comparison, not `localeCompare`. | The worst query takes 3 ms with 1,000 tools. `localeCompare` cost 15–25 ms on the first keystroke while ICU initialised. |
| A14 | **Scale features**: the sidebar renders a category's links only when it is opened, with at most 30 per category plus "View all". The home page shows 12 cards per category with "Show all", and results are capped at 60. | The home DOM stays at about 1,700 nodes whether there are 100 or 1,000 tools (see `docs/reports/scale-*.json`). |
| A15 | **Tool stylesheets** (`tool.css`, scoped to `[data-tool="<id>"]`) are declared in `styles` and loaded before the first mount. | Tools never render unstyled, and their CSS stays out of the initial bundle. |
| A16 | **Workers** follow one pattern: `new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })` through `createWorker`. It provides a timeout (terminate and recreate), progress, cancellation, and a main-thread fallback. The regex tester uses a Blob classic worker built from its own code, so a terminated worker can be recreated offline. | Heavy or dangerous work stays off the main thread. A runaway regex can only be stopped by terminating its worker. The build rewrites the `new URL` pattern to hashed files. |

## Build and delivery

| # | Decision | Why |
|---|----------|-----|
| B1 | `npm run build` (`scripts/build.mjs`) produces `dist/`. It contains hashed, code-split assets: the shell is the only initial JS, and each tool, library and worker is a separate lazy file. It also has route pages with `modulepreload`, precompressed `.br` and `.gz` files, `.htaccess` (Apache) and `_headers` (Netlify / Cloudflare Pages) with CSP and cache headers, and `robots.txt`. A sitemap is added when `SITE_URL` is set. | Static deploy to any host. Hashed assets are cached immutably; pages are revalidated. |
| B2 | **Budget**: the build fails if initial JS exceeds 100 KB gzip. It writes `dist/size-report.json` with per-tool sizes. | Enforces the performance target on every build. |
| B3 | **Disabled tools are never bundled**: the build replaces their loader. | "No unfinished tools in production." |
| B4 | Third-party libraries are bundled into `vendor/*.js` as ESM by `scripts/build-vendor.mjs`. Licences and versions are copied into `dist/licenses/`. Vendor files carry `// @ts-nocheck`. | No CDN. The type checker does not analyse minified third-party code. |
| B5 | Opening the site from `file://` is **no longer supported**. ES modules need http(s). | This is a consequence of A3. Every static host and Laragon work. |

## Security and privacy

| # | Decision | Why |
|---|----------|-----|
| S1 | **CSP on every page** (meta tag, and as a header in `dist/`): `default-src 'self'; script-src 'self' 'sha256-<boot script>'; connect-src 'none'; worker-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'`. Production headers add `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `X-Frame-Options: DENY` and COOP. | The browser itself blocks any network request with user data. Only the hashed boot script may run inline. |
| S2 | **User input is never executed**: no `eval`, `new Function`, string timers or unescaped `innerHTML`. ESLint rules ban them along with `fetch`, XHR, WebSocket, EventSource and `sendBeacon`. The registry validator rejects tool modules containing `eval` or `new Function`. | Requirement; prevents XSS from pasted content. |
| S3 | The e2e harness fails on any request to another origin and runs every tool scenario **offline**. | Proves both "no transmission" and "works offline once loaded". |
| S4 | The dev origin `http://jsonformatter.test` is not a secure context. Tools keep fallbacks: their own SHA-256, `getRandomValues` UUIDs, and `execCommand` copy. | Tools must work on the real origin. |
| S5 | MD5 and SHA-1 are labelled unsuitable for security. The JWT decoder permanently states that signatures are **not** verified, and never stores tokens. | Requirement; avoids false assurance. |

## Accessibility and UX

| # | Decision | Why |
|---|----------|-----|
| U1 | **axe-core** (WCAG 2.0/2.1/2.2 A and AA tags) runs on every page in light and dark themes, and in 11 UI states. Any violation fails. | Its first run found low-contrast subtle text and line numbers, unnamed icon-rail buttons, and a mismatched search label. All were fixed in the tokens and markup. |
| U2 | The icon rail keeps names available to assistive tech: labels are visually hidden, not `display: none`. The mobile drawer makes the rest of the page inert and closes with Escape or the backdrop. | Keyboard and screen-reader parity. |
| U3 | Route changes move focus to the page `h1` and update `document.title`. The status bar is an `aria-live` region. | Screen-reader users hear navigation and results. |
| U4 | Dark-theme `--accent` was lowered to `#2563eb` so white text on primary buttons and active chips reaches 4.5:1. | Contrast requirement. |

## Testing

| # | Decision | Why |
|---|----------|-----|
| T1 | Unit tests (`node --test`) sit next to code. They cover the platform (registry, preferences, search, router) and every tool's `core.js`. | Fast checks of logic and edge cases. |
| T2 | E2E (`tests/e2e/run.mjs`) runs headless Edge through `playwright-core`, with no browser download. It runs each tool's own scenario and generic checks: layout switches keep state, layout reset, theme switch, no overflow at 390 and 320px. It also runs shell scenarios. Targets: dev source (default), `E2E_TARGET=dist`, or `BASE_URL=http://jsonformatter.test`. | Same suite against development, the production build and the real origin. |
| T3 | Visual regression (`tests/visual/run.mjs`) runs every scenario at 7 viewports and 3 zoom levels, compared with approved baselines through pixelmatch. Each run also checks layout: page overflow, overlapping and clipped controls. A missing or changed baseline fails. Baselines are only written with `UPDATE_BASELINES=1`, after reviewing the images. | Requirement: no automatic approval of changed screenshots. |
| T4 | Performance (`tests/perf/run.mjs`) runs against `dist/` served with production headers. It measures cold loads (desktop, and mobile with 4× CPU throttle), cached navigation, search, layout switching and Lighthouse, and records the environment. | Evidence for the targets, in `docs/reports/`. |
| T5 | Scalability (`tests/scale/run.mjs`) runs the real shell with simulated registries of 100, 250, 500 and 1,000 tools, from `tests/scale/` only. | Simulated tools never reach the production directory. |
| T6 | ESLint (flat config, ESM) and TypeScript `checkJs` (`jsconfig.json`) cover app, ui, templates, registry, config and each tool's `tool.js`. | Catches contract mistakes in tool modules. |

## Superseded Phase 1 decisions

- **Separate pages:** one static page per tool with globals from `js/common.js`, plus UMD cores in `js/core/`. These are replaced by A1–A4 and A7. The cores were ported to ESM `src/tools/<id>/core.js`, with all Phase 1 unit tests ported.
- **The JSON Formatter's `app.js`:** kept untouched in Phase 1, it is now a tool module (`src/tools/json-formatter/`). Its processing core is a verbatim port, and all original actions, ids and outputs are kept and covered by its e2e regression scenario.
  - The JSON page moved from `index.html` to `json-formatter.html`, because the home page is now the All Tools directory.
  - The old `jf-theme` preference is migrated once.
- **Phase 1 tooling:** `npm run build` used to mean vendor bundling; that is now `npm run vendor`.
