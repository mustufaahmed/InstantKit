/**
 * Route pages. Every route is a real HTML file generated from the registry, so direct
 * links and old bookmarks work on any static host. All pages share one shell template.
 *
 * Used by:
 *   npm run routes   -> writes the development pages into the project root (they load
 *                       the unbundled ES modules from src/, no build needed)
 *   scripts/build.mjs -> writes the production pages into dist/ with hashed assets
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { ICON_PATHS } = await import(pathToFileURL(join(root, 'src/ui/icons.generated.js')).href);

/**
 * Applies theme, sidebar and editor preferences before first paint (no flash, no layout
 * shift). Must stay in sync with src/app/prefs.js (key and shape); validated defensively.
 */
export const BOOT_SCRIPT = "(function(){var d=document.documentElement,p={};try{p=JSON.parse(localStorage.getItem('devtools:prefs:v1'))||{};if(!p.theme){var l=localStorage.getItem('jf-theme');if(l==='dark'||l==='light')p.theme=l}}catch(e){p={}}var t=p.theme==='light'||p.theme==='dark'?p.theme:(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');d.setAttribute('data-theme',t);d.setAttribute('data-sidebar',p.sidebar&&p.sidebar.collapsed===true?'collapsed':'expanded');var e=p.editor||{};if([12,13,14,16].indexOf(e.fontSize)>=0)d.setAttribute('data-code-size',String(e.fontSize));d.setAttribute('data-wrap',e.wrap===false?'off':'on');d.setAttribute('data-lines',e.lineNumbers===false?'off':'on')})();";

export const BOOT_HASH = "'sha256-" + createHash('sha256').update(BOOT_SCRIPT).digest('base64') + "'";

/** Content Security Policy for every page (meta tag; mirrored as a header in dist/.htaccess). */
export const CSP = [
  "default-src 'self'",
  "script-src 'self' " + BOOT_HASH,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'none'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * @param {{ title: string, description: string, css: string, js: string, preload?: string[], canonical?: string }} o
 */
export function pageHtml(o) {
  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="${esc(CSP)}">
  <meta name="referrer" content="no-referrer">
  <title>${esc(o.title)}</title>
  <meta name="description" content="${esc(o.description)}">
  <meta name="color-scheme" content="light dark">${o.canonical ? `\n  <link rel="canonical" href="${esc(o.canonical)}">` : ''}
  <script>${BOOT_SCRIPT}</script>
  <link rel="icon" href="data:,">
  <link rel="stylesheet" href="${esc(o.css)}">
  <link rel="modulepreload" href="${esc(o.js)}">${(o.preload || []).map((p) => `\n  <link rel="modulepreload" href="${esc(p)}">`).join('')}
</head>
<body>
  <div class="app" id="app">
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="app-header" id="appHeader"></header>
    <nav class="sidebar" id="sidebar" aria-label="Tools"></nav>
    <div class="sidebar-backdrop" id="sidebarBackdrop"></div>
    <main class="app-main" id="main" tabindex="-1">
      <noscript><p style="padding:24px">These tools run in your browser and need JavaScript enabled.</p></noscript>
    </main>
    <footer class="statusbar">
      <span id="status" class="status" role="status" aria-live="polite">Ready</span>
      <span class="local-note"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS['shield-check']}</svg><span>Processed locally &middot; nothing is uploaded</span></span>
    </footer>
  </div>
  <script type="module" src="${esc(o.js)}"></script>
</body>
</html>
`;
}

/** Load the registry and site config (ES modules) from src/. */
export async function loadSource() {
  const { TOOLS, ROUTE_ALIASES } = await import(pathToFileURL(join(root, 'src/registry/tools.js')).href);
  const { CATEGORIES } = await import(pathToFileURL(join(root, 'src/config/categories.js')).href);
  const { SITE } = await import(pathToFileURL(join(root, 'src/config/site.js')).href);
  return { TOOLS, ROUTE_ALIASES, CATEGORIES, SITE };
}

/**
 * All route pages: [{ file, title, description, path }].
 */
export async function routeList() {
  const { TOOLS, ROUTE_ALIASES, SITE } = await loadSource();
  const pages = [{ file: 'index.html', title: 'All tools \u2014 ' + SITE.name, description: SITE.tagline, path: '' }];
  for (const t of TOOLS.filter((x) => x.enabled)) {
    pages.push({ file: t.slug + '.html', title: t.name + ' \u2014 ' + SITE.name, description: t.description, path: t.slug + '.html', tool: t.id });
    for (const legacy of t.legacyPaths || []) pages.push({ file: legacy, title: t.name + ' \u2014 ' + SITE.name, description: t.description, path: t.slug + '.html', alias: true, tool: t.id });
  }
  for (const [file, target] of Object.entries(ROUTE_ALIASES)) {
    pages.push({ file, title: SITE.name, description: SITE.tagline, path: target === 'index.html' ? '' : target, alias: true });
  }
  return { pages, SITE };
}

/** Write route pages into `dir`. */
export async function writeRoutes(dir, assets) {
  const { pages, SITE } = await routeList();
  for (const p of pages) {
    const canonical = SITE.url && !p.alias ? SITE.url.replace(/\/$/, '') + '/' + p.path : undefined;
    const preload = typeof assets.preload === 'function' ? assets.preload(p) : assets.preload;
    writeFileSync(join(dir, p.file), pageHtml({ title: p.title, description: p.description, css: assets.css, js: assets.js, preload, canonical }));
  }
  return pages;
}

// CLI: development pages in the project root.
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pages = await writeRoutes(root, { css: 'src/styles/app.css', js: 'src/app/main.js' });
  console.log('routes:', pages.map((p) => p.file).join(', '));
}
