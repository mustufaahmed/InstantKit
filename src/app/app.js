// @ts-check
/**
 * The application: persistent shell + router + directory + tool host.
 * Started by src/app/main.js; tool code is imported lazily per route.
 */
import { registry as productionRegistry } from '../registry/index.js';
import { createPrefs, safeLocalStorage, applyDocumentPrefs } from './prefs.js';
import { createRoutes, startRouter } from './router.js';
import { createShell } from './shell.js';
import { createHome } from './home.js';
import { createToolHost } from './toolhost.js';
import { createSearchIndex } from './search.js';
import { h, whenIdle } from '../ui/dom.js';
import { emptyState } from '../ui/components.js';
import { SITE } from '../config/site.js';

/**
 * Start the app. `registry` is injectable so tests can run the same shell against a
 * simulated registry (tests/scale/); production always uses the real one.
 * @param {{ registry?: import('../registry/index.js').Registry, base?: URL }} [opts]
 */
export function startApp(opts = {}) {
  const registry = opts.registry || productionRegistry;
  const base = opts.base || new URL('./', location.href);
  const prefs = createPrefs(safeLocalStorage());
  applyDocumentPrefs(prefs.value);

  const routes = createRoutes(registry, base);
  const index = createSearchIndex(registry.tools, registry.categoryById);

  /** @type {ReturnType<typeof import('./palette.js').createPalette> | null} */
  let palette = null;
  /** @type {ReturnType<typeof import('./prefs-dialog.js').createPreferencesDialog> | null} */
  let prefsDialog = null;
  /** @type {import('../registry/types.js').ToolEntry | null} */
  let currentTool = null;

  async function openPalette() {
    if (!palette) {
      const { createPalette } = await import('./palette.js');
      palette = palette || createPalette({ registry, prefs, routes, index, navigate: (href) => router.navigate(href), currentTool: () => currentTool });
    }
    palette.open();
  }
  async function openPreferences() {
    if (!prefsDialog) {
      const { createPreferencesDialog } = await import('./prefs-dialog.js');
      prefsDialog = prefsDialog || createPreferencesDialog({ prefs, setStatus: (k, m) => shell.setStatus(k, m) });
    }
    prefsDialog.open();
  }

  const shell = createShell({ registry, prefs, routes, openPalette, openPreferences });
  const home = createHome({ registry, prefs, routes, index, setStatus: shell.setStatus });
  const host = createToolHost({ registry, prefs, routes, setStatus: shell.setStatus });

  const view = h('div', { class: 'view', id: 'view' });
  shell.main.replaceChildren(view);

  /** @type {{ kind: string, unmount: () => void, update?: (s: any) => void, toolId?: string }} */
  let active = { kind: 'none', unmount: () => {} };

  /** @param {import('./router.js').Route} route @param {{ initial: boolean, pop: boolean }} info */
  function render(route, info) {
    const t0 = performance.now();
    shell.setRoute(route);
    if (route.kind === 'home' && active.kind === 'home' && active.update) {
      active.update({ category: route.category, query: route.query });
    } else if (route.kind === 'tool' && active.kind === 'tool' && active.toolId === route.entry.id) {
      // Same tool (e.g. history entry differing only in hash): keep it mounted.
    } else {
      active.unmount();
      if (route.kind === 'home') {
        document.documentElement.removeAttribute('data-focus');
        view.className = 'view scroll';
        const m = home.mount(view, { category: route.category, query: route.query });
        active = { kind: 'home', unmount: m.unmount, update: m.update };
        currentTool = null;
      } else if (route.kind === 'tool') {
        view.className = 'view';
        const unmount = host.mount(view, route.entry);
        active = { kind: 'tool', unmount, toolId: route.entry.id };
        currentTool = route.entry;
      } else {
        view.className = 'view scroll';
        view.replaceChildren(emptyState({ icon: 'search-x', title: 'Page not found', text: 'This address does not match any tool.' }, h('a', { class: 'btn', href: routes.homeHref() }, 'Browse all tools')));
        active = { kind: 'notfound', unmount: () => {} };
        currentTool = null;
      }
    }
    const cat = route.kind === 'home' && route.category ? registry.categoryById.get(route.category) : null;
    document.title = route.kind === 'tool' ? route.entry.name + ' \u2014 ' + SITE.name : (cat ? cat.name + ' \u2014 ' : 'All tools \u2014 ') + SITE.name;
    if (!info.initial) {
      // Move focus to the new page heading for keyboard and screen reader users.
      const h1 = /** @type {HTMLElement | null} */ (view.querySelector('h1'));
      if (h1) h1.focus({ preventScroll: true });
      if (!info.pop) view.scrollTop = 0;
    }
    performance.measure('route:' + (route.kind === 'tool' ? route.entry.id : route.kind), { start: t0, end: performance.now() });
  }

  const router = startRouter({ routes, render });
  window.addEventListener('devtools:navigate', (e) => router.navigate(/** @type {CustomEvent} */ (e).detail));

  // Global shortcut: Ctrl/Cmd+K opens tool search everywhere.
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openPalette();
    }
  });

  // Intent-based prefetch: start loading a tool when its link is hovered or focused.
  /** @param {Event} e */
  const intent = (e) => {
    const a = /** @type {HTMLElement} */ (e.target).closest && /** @type {HTMLElement} */ (e.target).closest('a[href]');
    if (!(a instanceof HTMLAnchorElement)) return;
    const route = routes.parse(new URL(a.href));
    if (route.kind === 'tool') host.prefetch(route.entry);
  };
  document.addEventListener('pointerover', intent, { passive: true });
  document.addEventListener('focusin', intent);

  // When idle: prefetch the user's most used tools (favorites first, then recents; at most 3)
  // and the palette, so they open instantly. Nothing else is preloaded.
  whenIdle(() => {
    const ids = [...new Set([...prefs.value.favorites, ...prefs.value.recent])].slice(0, 3);
    for (const id of ids) { const t = registry.byId.get(id); if (t) host.prefetch(t); }
    import('./palette.js').catch(() => {});
  });

  return { router, prefs, registry };
}
