// @ts-check
/**
 * Client-side router. Every route is a real static file (index.html, <slug>.html, generated
 * from the registry), so direct links, refreshes and old bookmarks work on any static host
 * with no server rewrites. Inside the app, same-origin links to known routes are handled
 * with the History API: the shell stays mounted and only the view changes.
 */
import { ROUTE_ALIASES } from '../registry/tools.js';
import { isModifiedClick } from '../ui/dom.js';

/**
 * @typedef {import('../registry/index.js').Registry} Registry
 * @typedef {{ kind: 'home', category: string, query: string } | { kind: 'tool', entry: import('../registry/types.js').ToolEntry } | { kind: 'notfound', path: string }} Route
 */

/** File name of a URL's path ('' for a directory). @param {URL} url */
function fileOf(url) {
  const seg = url.pathname.split('/').pop() || '';
  try { return decodeURIComponent(seg); } catch (e) { return seg; }
}

/**
 * @param {Registry} registry
 * @param {URL} base   Directory URL the site is served from.
 */
export function createRoutes(registry, base) {
  /** @type {Map<string, string>} file name -> canonical file name */
  const aliases = new Map(Object.entries(ROUTE_ALIASES));
  for (const t of registry.tools) for (const p of t.legacyPaths || []) aliases.set(p, t.slug + '.html');

  /** @param {URL} url @returns {Route} */
  function parse(url) {
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return { kind: 'notfound', path: url.pathname };
    let file = fileOf(url);
    if (url.pathname.slice(base.pathname.length).includes('/')) return { kind: 'notfound', path: url.pathname };
    file = aliases.get(file) || file;
    if (file === '' || file === 'index.html') {
      const cat = url.searchParams.get('category') || '';
      return { kind: 'home', category: registry.categoryById.has(cat) ? cat : '', query: url.searchParams.get('q') || '' };
    }
    const m = /^([a-z0-9-]+)\.html$/.exec(file);
    const entry = m ? registry.bySlug.get(m[1]) : undefined;
    return entry ? { kind: 'tool', entry } : { kind: 'notfound', path: url.pathname };
  }

  return {
    parse,
    /** Canonical URL for an alias path (e.g. tools.html -> ./), or null. @param {URL} url */
    canonical(url) {
      const file = fileOf(url);
      const target = aliases.get(file);
      if (!target) return null;
      const out = new URL(target === 'index.html' ? './' : target, url);
      out.search = url.search;
      out.hash = url.hash;
      return out.href;
    },
    /** @param {import('../registry/types.js').ToolEntry} entry */
    toolHref: (entry) => entry.slug + '.html',
    /** @param {{ category?: string, q?: string }} [params] */
    homeHref(params = {}) {
      const sp = new URLSearchParams();
      if (params.category) sp.set('category', params.category);
      if (params.q) sp.set('q', params.q);
      const qs = sp.toString();
      return './' + (qs ? '?' + qs : '');
    },
  };
}

/**
 * @param {{ routes: ReturnType<typeof createRoutes>, render: (route: Route, info: { initial: boolean, pop: boolean }) => void }} opts
 */
export function startRouter({ routes, render }) {
  /** @param {string} href @param {{ replace?: boolean }} [o] */
  function navigate(href, o = {}) {
    const url = new URL(href, location.href);
    const route = routes.parse(url);
    if (route.kind === 'notfound') { location.assign(url.href); return; }
    if (url.href === location.href && !o.replace) return;
    if (o.replace) history.replaceState(null, '', url.href);
    else history.pushState(null, '', url.href);
    render(route, { initial: false, pop: false });
  }

  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || isModifiedClick(e)) return;
    const a = /** @type {HTMLElement} */ (e.target).closest('a[href]');
    if (!(a instanceof HTMLAnchorElement) || a.target || a.hasAttribute('download') || a.dataset.native !== undefined) return;
    const url = new URL(a.href);
    if (url.origin !== location.origin) return;
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return; // in-page anchor
    const route = routes.parse(url);
    if (route.kind === 'notfound') return;
    e.preventDefault();
    navigate(url.href);
  });

  window.addEventListener('popstate', () => render(routes.parse(new URL(location.href)), { initial: false, pop: true }));

  // Canonicalise legacy aliases (e.g. tools.html -> ./) without a reload.
  const canonical = routes.canonical(new URL(location.href));
  if (canonical) history.replaceState(null, '', canonical);
  const first = routes.parse(new URL(location.href));
  render(first, { initial: true, pop: false });

  return { navigate };
}
