// @ts-check
/**
 * Tool host: renders a tool page inside the persistent shell — heading (breadcrumbs, title,
 * favorite, layout selector, focus mode) and the tool body — lazy-loads the tool module,
 * mounts it with a ToolContext, and unmounts it (aborting listeners, releasing workers and
 * timers) when navigating away.
 *
 * Layout priority (spec §8): explicit per-tool preference > global preference >
 * tool default > responsive fallback (applied by the workspace from its width).
 */
import { h, icon } from '../ui/dom.js';
import { createMenuButton } from '../ui/menu.js';
import { emptyState, button, loading } from '../ui/components.js';
import { LAYOUT_LABELS } from '../registry/templates.js';

/**
 * @typedef {import('../registry/types.js').ToolEntry} ToolEntry
 * @typedef {import('./prefs.js').PrefStore} PrefStore
 */

/** @type {Map<string, Promise<{ default: import('../registry/types.js').ToolModule }>>} */
const moduleCache = new Map();

/** Load (once) a tool module. @param {ToolEntry} entry */
export function loadTool(entry) {
  let p = moduleCache.get(entry.id);
  if (!p) {
    // A tool may ship its own stylesheet (`styles: [new URL('./tool.css', import.meta.url)]`);
    // it is loaded before the first mount so the tool never renders unstyled.
    p = entry.load().then(async (mod) => {
      const urls = (mod.default && mod.default.styles) || [];
      await Promise.all(urls.map((u) => loadStylesheet(String(u))));
      return mod;
    });
    moduleCache.set(entry.id, p);
    p.catch(() => moduleCache.delete(entry.id)); // allow a retry after a failed load
  }
  return p;
}

/** @type {Map<string, Promise<void>>} */
const sheets = new Map();
/** Add a stylesheet once; resolves when loaded (or failed: tools still work unstyled). @param {string} href */
export function loadStylesheet(href) {
  let p = sheets.get(href);
  if (!p) {
    p = new Promise((resolve) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.onload = () => resolve();
      link.onerror = () => { sheets.delete(href); link.remove(); resolve(); };
      document.head.append(link);
    });
    sheets.set(href, p);
  }
  return p;
}

/**
 * Resolve the preferred layout for a tool.
 * @param {ToolEntry} entry
 * @param {import('./prefs.js').Prefs} p
 */
export function resolveLayout(entry, p) {
  const own = p.toolLayouts[entry.id];
  if (own && entry.layouts.includes(/** @type {any} */ (own))) return own;
  if (entry.layouts.includes(p.toolbar)) return p.toolbar;
  return entry.defaultLayout;
}

/**
 * @param {{ registry: import('../registry/index.js').Registry, prefs: PrefStore, routes: ReturnType<typeof import('./router.js').createRoutes>, setStatus: (k: '' | 'ok' | 'error' | 'busy', m: string) => void }} deps
 */
export function createToolHost({ registry, prefs, routes, setStatus }) {
  /** @type {(() => void) | null} */
  let primary = null;

  // One global listener for the primary action shortcut (Ctrl/Cmd+Enter).
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && primary && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      primary();
    }
  });

  /**
   * Mount a tool into `view`. Returns an unmount function.
   * @param {HTMLElement} view
   * @param {ToolEntry} entry
   */
  function mount(view, entry) {
    const ac = new AbortController();
    /** @type {(() => void)[]} */
    const cleanups = [];
    /** @type {((layout: string) => void)[]} */
    const layoutListeners = [];
    let destroyed = false;

    const cat = registry.categoryById.get(entry.category);
    const favBtn = h('button', { type: 'button', class: 'icon-btn sm fav-btn', id: 'btnFavorite' });
    const syncFav = () => {
      const on = prefs.isFavorite(entry.id);
      favBtn.setAttribute('aria-pressed', String(on));
      favBtn.setAttribute('aria-label', on ? 'Remove from favorites' : 'Add to favorites');
      favBtn.setAttribute('data-tooltip', on ? 'Remove from favorites' : 'Add to favorites');
      favBtn.replaceChildren(icon('star'));
    };
    favBtn.addEventListener('click', () => {
      const on = prefs.toggleFavorite(entry.id);
      setStatus('ok', on ? entry.name + ' added to favorites' : entry.name + ' removed from favorites');
    });
    syncFav();

    const actions = h('div', { class: 'heading-actions' });
    if (entry.layouts.length > 1) {
      const layoutMenu = createMenuButton({
        id: 'btnLayout', label: 'Layout', text: 'Layout', className: 'btn ghost sm', align: 'right',
        items: () => {
          const current = resolveLayout(entry, prefs.value);
          return [
            ...entry.layouts.map((l) => ({ type: /** @type {const} */ ('radio'), value: l, label: LAYOUT_LABELS[l], icon: l === 'vertical' ? 'columns-3' : 'panel-top', checked: l === current })),
            { type: /** @type {const} */ ('separator') },
            { type: /** @type {const} */ ('item'), value: '__reset', label: 'Reset to default layout', icon: 'rotate-ccw', id: 'layoutReset' },
          ];
        },
        onSelect: (it) => {
          if (it.value === '__reset') {
            prefs.update('toolLayouts', (p) => { delete p.toolLayouts[entry.id]; });
            setStatus('ok', 'Layout reset to default (' + LAYOUT_LABELS[/** @type {'vertical'} */ (resolveLayout(entry, prefs.value))].toLowerCase() + ')');
          } else {
            prefs.update('toolLayouts', (p) => { p.toolLayouts[entry.id] = /** @type {string} */ (it.value); });
            setStatus('ok', 'Layout: ' + LAYOUT_LABELS[/** @type {'vertical'} */ (it.value)].toLowerCase());
          }
        },
      });
      layoutMenu.el.classList.add('layout-menu');
      actions.append(layoutMenu.el);
    }
    const focusBtn = h('button', { type: 'button', class: 'icon-btn sm', id: 'btnFocus', 'data-tooltip-pos': 'left' });
    const syncFocus = () => {
      const on = document.documentElement.hasAttribute('data-focus');
      focusBtn.replaceChildren(icon(on ? 'minimize-2' : 'maximize-2'));
      focusBtn.setAttribute('aria-pressed', String(on));
      focusBtn.setAttribute('aria-label', on ? 'Exit focus mode (Esc)' : 'Focus mode');
      focusBtn.setAttribute('data-tooltip', on ? 'Exit focus mode (Esc)' : 'Focus mode');
    };
    focusBtn.addEventListener('click', () => setFocusMode(!document.documentElement.hasAttribute('data-focus')));
    syncFocus();
    actions.append(focusBtn);

    const body = h('div', { class: 'tool-body', id: 'toolBody', 'data-tool': entry.id });
    view.replaceChildren(h('div', { class: 'tool-page', 'data-tool': entry.id, 'data-template': entry.template },
      h('div', { class: 'tool-heading' },
        h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, h('ol', null,
          h('li', { class: 'crumb-parent' }, h('a', { href: routes.homeHref() }, 'All tools')),
          cat ? h('li', { class: 'crumb-parent' }, h('a', { href: routes.homeHref({ category: cat.id }) }, cat.name)) : null,
          h('li', { class: 'tool-title', 'aria-current': 'page' }, h('span', { class: 'tool-icon sm' }, icon(entry.icon)), h('h1', { tabindex: '-1', title: entry.description }, entry.name)))),
        favBtn,
        actions),
      body));

    /** @param {boolean} on */
    function setFocusMode(on) {
      if (on) document.documentElement.setAttribute('data-focus', ''); else document.documentElement.removeAttribute('data-focus');
      syncFocus();
      setStatus('', on ? 'Focus mode on \u2014 press Esc to exit' : 'Focus mode off');
      focusBtn.focus();
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && document.documentElement.hasAttribute('data-focus') && !document.querySelector('dialog[open], .menu')) setFocusMode(false);
    }, { signal: ac.signal });

    let lastLayout = resolveLayout(entry, prefs.value);
    prefs.subscribe((key) => {
      if (key === 'favorites' || key === '*') syncFav();
      if (key === 'toolLayouts' || key === 'toolbar' || key === '*') {
        const next = resolveLayout(entry, prefs.value);
        if (next !== lastLayout) { lastLayout = next; layoutListeners.forEach((fn) => fn(next)); }
      }
    }, ac.signal);

    /** @type {import('../registry/types.js').ToolContext} */
    const ctx = {
      entry,
      root: body,
      signal: ac.signal,
      onCleanup: (fn) => { cleanups.push(fn); },
      status: (kind, message) => { if (!destroyed) setStatus(kind, message); },
      onPrimaryShortcut: (fn) => { primary = () => fn(new KeyboardEvent('keydown')); },
      onLayoutChange: (cb) => { layoutListeners.push(cb); },
      layout: () => lastLayout,
      panels: {
        get: (key) => prefs.value.panels[key],
        set: (key, ratio) => prefs.update('panels', (p) => { p.panels[key] = ratio; }),
        reset: (key) => prefs.update('panels', (p) => { delete p.panels[key]; }),
        subscribe: (cb) => prefs.subscribe((k) => { if (k === 'panels' || k === '*') cb(); }, ac.signal),
      },
    };

    // Show a spinner only if loading takes noticeable time (cached modules render at once).
    const spinTimer = setTimeout(() => { if (!body.childElementCount) body.append(loading('Loading ' + entry.name + '…')); }, 150);
    const t0 = performance.now();
    setStatus('', 'Ready');

    loadTool(entry).then((mod) => {
      clearTimeout(spinTimer);
      if (destroyed) return;
      body.replaceChildren();
      performance.mark('tool-loaded:' + entry.id);
      const instance = mod.default.mount(ctx);
      if (instance && instance.unmount) cleanups.push(instance.unmount);
      performance.measure('tool-ready:' + entry.id, { start: t0, end: performance.now() });
      prefs.touchRecent(entry.id);
    }).catch((err) => {
      clearTimeout(spinTimer);
      if (destroyed) return;
      console.warn('Tool failed to load', entry.id, err);
      body.replaceChildren(emptyState({ icon: 'circle-alert', error: true, title: 'This tool could not be loaded', text: 'Check your connection and try again. Your other tools keep working.' },
        button({ label: 'Retry', id: 'btnRetry', icon: 'refresh-cw', onClick: () => { unmount(); const again = mount(view, entry); current = again; } })));
      setStatus('error', entry.name + ' could not be loaded');
    });

    let current = unmount;
    function unmount() {
      if (destroyed) return;
      destroyed = true;
      clearTimeout(spinTimer);
      primary = null;
      ac.abort();
      for (const fn of cleanups.reverse()) { try { fn(); } catch (e) { console.warn('cleanup failed', e); } }
      cleanups.length = 0;
    }
    return () => current();
  }

  /** Warm a tool module (on hover/focus intent or idle). @param {ToolEntry} entry */
  function prefetch(entry) { loadTool(entry).catch(() => {}); }

  return { mount, prefetch };
}
