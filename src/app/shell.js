// @ts-check
/**
 * Persistent application shell: compact header, categorized sidebar (expanded, icon rail,
 * or mobile drawer), status bar. Built once; route changes only update active states.
 * Everything here is generated from the registry and categories.
 */
import { h, icon, modKeyLabel, isMac } from '../ui/dom.js';
import { createMenuButton } from '../ui/menu.js';
import { SITE } from '../config/site.js';
import { applyDocumentPrefs } from './prefs.js';

/** Tools listed per category in the sidebar before a "View all" link (keeps the DOM small). */
const SIDEBAR_CATEGORY_LIMIT = 30;

/**
 * @typedef {import('../registry/index.js').Registry} Registry
 * @typedef {import('./prefs.js').PrefStore} PrefStore
 * @typedef {import('./router.js').Route} Route
 */

/**
 * @param {{ registry: Registry, prefs: PrefStore, routes: ReturnType<typeof import('./router.js').createRoutes>, openPalette: () => void, openPreferences: () => void }} deps
 */
export function createShell({ registry, prefs, routes, openPalette, openPreferences }) {
  const root = document.documentElement;
  const header = /** @type {HTMLElement} */ (document.getElementById('appHeader'));
  const sidebar = /** @type {HTMLElement} */ (document.getElementById('sidebar'));
  const backdrop = /** @type {HTMLElement} */ (document.getElementById('sidebarBackdrop'));
  const main = /** @type {HTMLElement} */ (document.getElementById('main'));
  const statusEl = /** @type {HTMLElement} */ (document.getElementById('status'));
  const drawerQuery = matchMedia('(max-width: 1023.98px)');

  /** @type {Route | null} */
  let current = null;

  /* ---------------- Header ---------------- */
  const menuBtn = h('button', { type: 'button', class: 'icon-btn', id: 'btnSidebar', 'aria-controls': 'sidebar' });
  const searchBtn = h('button', { type: 'button', class: 'header-search', id: 'btnSearch', 'aria-keyshortcuts': isMac ? 'Meta+K' : 'Control+K', 'aria-haspopup': 'dialog', onClick: () => openPalette() },
    icon('search'), h('span', null, 'Search tools…'), h('span', { class: 'kbd' }, modKeyLabel + ' K'));
  const allToolsLink = h('a', { href: routes.homeHref(), class: 'btn ghost sm only-wide-sm', id: 'linkAllTools' }, icon('layout-grid'), h('span', { class: 'rail-hide' }, 'All tools'));
  const themeMenu = createMenuButton({
    id: 'btnTheme',
    label: 'Theme',
    icon: themeIcon(prefs.value.theme),
    align: 'right',
    items: () => ['light', 'dark', 'system'].map((t) => ({
      type: 'radio', value: t, checked: prefs.value.theme === t, icon: themeIcon(t),
      label: t === 'system' ? 'System' : t === 'light' ? 'Light' : 'Dark',
    })),
    onSelect: (it) => prefs.update('theme', (p) => { p.theme = /** @type {any} */ (it.value); }),
  });
  const prefsBtn = h('button', { type: 'button', class: 'icon-btn', id: 'btnPreferences', 'aria-label': 'Preferences', 'data-tooltip': 'Preferences', 'data-tooltip-pos': 'left', 'aria-haspopup': 'dialog', onClick: () => openPreferences() }, icon('settings'));
  header.append(
    menuBtn,
    h('a', { href: routes.homeHref(), class: 'brand', 'aria-label': SITE.name + ' home' }, h('span', { class: 'brand-mark' }, icon('braces')), h('span', { class: 'brand-text' }, SITE.name)),
    searchBtn,
    h('div', { class: 'header-actions' }, allToolsLink, themeMenu.el, prefsBtn),
  );

  /** @param {string} t */
  function themeIcon(t) { return t === 'dark' ? 'moon' : t === 'light' ? 'sun' : 'monitor'; }

  function syncMenuButton() {
    const drawer = drawerQuery.matches;
    const collapsed = prefs.value.sidebar.collapsed;
    menuBtn.replaceChildren(icon(drawer ? 'menu' : collapsed ? 'panel-left-open' : 'panel-left-close'));
    const label = drawer ? 'Open navigation' : collapsed ? 'Expand sidebar' : 'Collapse sidebar';
    menuBtn.setAttribute('aria-label', label);
    menuBtn.setAttribute('data-tooltip', label);
    menuBtn.setAttribute('aria-expanded', String(drawer ? root.dataset.drawer === 'open' : !collapsed));
  }

  menuBtn.addEventListener('click', () => {
    if (drawerQuery.matches) setDrawer(root.dataset.drawer !== 'open');
    else prefs.update('sidebar', (p) => { p.sidebar.collapsed = !p.sidebar.collapsed; });
  });

  /* ---------------- Drawer (narrow screens) ---------------- */
  /** @param {boolean} open */
  function setDrawer(open) {
    if (open) {
      root.dataset.drawer = 'open';
      main.inert = true;
      header.inert = true;
      sidebar.removeAttribute('aria-hidden');
      // Focus after the drawer becomes visible (it is visibility:hidden while closed).
      requestAnimationFrame(() => /** @type {HTMLElement | null} */ (sidebar.querySelector('a, button'))?.focus());
    } else if (root.dataset.drawer === 'open') {
      delete root.dataset.drawer;
      main.inert = false;
      header.inert = false;
      menuBtn.focus();
    }
    syncDrawerA11y();
    syncMenuButton();
  }
  function syncDrawerA11y() {
    // A closed drawer is off-screen: hide it from assistive tech and keyboard.
    const hidden = drawerQuery.matches && root.dataset.drawer !== 'open';
    sidebar.inert = hidden;
    if (hidden) sidebar.setAttribute('aria-hidden', 'true'); else sidebar.removeAttribute('aria-hidden');
  }
  backdrop.addEventListener('click', () => setDrawer(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && root.dataset.drawer === 'open') { e.stopPropagation(); setDrawer(false); } });
  drawerQuery.addEventListener('change', () => {
    if (!drawerQuery.matches && root.dataset.drawer === 'open') {
      delete root.dataset.drawer; main.inert = false; header.inert = false;
    }
    syncDrawerA11y();
    syncMenuButton();
  });

  /* ---------------- Sidebar ---------------- */
  const scroll = h('div', { class: 'sidebar-scroll' });
  const collapseBtn = h('button', { type: 'button', class: 'icon-btn sm only-wide', id: 'btnSidebarCollapse', onClick: () => prefs.update('sidebar', (p) => { p.sidebar.collapsed = !p.sidebar.collapsed; }) });
  sidebar.append(scroll, h('div', { class: 'sidebar-foot' },
    h('span', { class: 'hint rail-hide' }, registry.tools.length + ' tools'),
    collapseBtn));

  /** @param {import('../registry/types.js').ToolEntry} t @param {string} [section] */
  function toolLink(t, section) {
    return h('li', null, h('a', {
      class: 'side-link', href: routes.toolHref(t), 'data-tool': t.id, 'data-section': section || null,
      'data-tooltip': t.name, 'data-tooltip-pos': 'right',
    }, h('span', { class: 'tool-icon sm' }, icon(t.icon)), h('span', null, t.name)));
  }

  function renderSidebar() {
    const p = prefs.value;
    const activeId = current && current.kind === 'tool' ? current.entry.id : '';
    const activeCat = current && current.kind === 'tool' ? current.entry.category : '';
    const sections = [];

    sections.push(h('div', { class: 'side-section' }, h('ul', { class: 'side-list' },
      h('li', null, h('a', { class: 'side-link', href: routes.homeHref(), id: 'sideAllTools', 'data-tooltip': 'All tools', 'data-tooltip-pos': 'right' }, icon('layout-grid'), h('span', null, 'All tools'))))));

    const favs = p.favorites.map((id) => registry.byId.get(id)).filter(Boolean);
    if (favs.length) {
      sections.push(h('div', { class: 'side-section', id: 'sideFavorites' },
        h('div', { class: 'side-label' }, 'Favorites'),
        h('ul', { class: 'side-list' }, favs.map((t) => toolLink(/** @type {any} */ (t), 'favorites')))));
    }
    const recents = p.recent.map((id) => registry.byId.get(id)).filter(Boolean).slice(0, 5);
    if (recents.length) {
      sections.push(h('div', { class: 'side-section rail-hide', id: 'sideRecent' },
        h('div', { class: 'side-label' }, 'Recently used'),
        h('ul', { class: 'side-list' }, recents.map((t) => toolLink(/** @type {any} */ (t), 'recent')))));
    }

    const cats = h('ul', { class: 'side-list' });
    for (const c of registry.categories) {
      const tools = registry.toolsByCategory.get(c.id) || [];
      const open = c.id === activeCat || p.sidebar.open[c.id] === true;
      const listId = 'side-cat-' + c.id;
      const btn = h('button', {
        type: 'button', class: 'side-cat' + (c.id === activeCat ? ' has-active' : ''), 'aria-expanded': String(open), 'aria-controls': listId,
        'data-category': c.id, 'data-tooltip': c.name, 'data-tooltip-pos': 'right',
      }, icon(c.icon), h('span', null, c.name), h('span', { class: 'count' }, String(tools.length)), icon('chevron-right', 'chev'));
      const li = h('li', null, btn);
      const sub = h('ul', { class: 'side-tools', id: listId, hidden: !open });
      // Tool links are created only when a category is open (keeps the DOM small with many tools).
      const fill = () => {
        if (sub.childElementCount) return;
        tools.slice(0, SIDEBAR_CATEGORY_LIMIT).forEach((t) => sub.append(toolLink(t, 'category')));
        if (tools.length > SIDEBAR_CATEGORY_LIMIT) {
          sub.append(h('li', null, h('a', { class: 'side-link side-more', href: routes.homeHref({ category: c.id }) }, h('span', null, 'View all ' + tools.length + ' \u2192'))));
        }
      };
      if (open) fill();
      btn.addEventListener('click', () => {
        if (root.dataset.sidebar === 'collapsed' && !drawerQuery.matches) {
          // Icon rail: a category icon opens that category's listing.
          btn.closest('nav')?.querySelector('a')?.blur();
          window.dispatchEvent(new CustomEvent('devtools:navigate', { detail: routes.homeHref({ category: c.id }) }));
          return;
        }
        const next = btn.getAttribute('aria-expanded') !== 'true';
        btn.setAttribute('aria-expanded', String(next));
        if (next) fill();
        sub.hidden = !next;
        prefs.update('sidebar', (q) => { q.sidebar.open[c.id] = next; });
      });
      li.append(sub);
      cats.append(li);
    }
    sections.push(h('div', { class: 'side-section' }, h('div', { class: 'side-label' }, 'Categories'), cats));

    const scrollTop = scroll.scrollTop;
    scroll.replaceChildren(...sections);
    // Writing scrollTop forces a synchronous layout: only restore a real scroll position.
    if (scrollTop) scroll.scrollTop = scrollTop;
    markActive(activeId);
  }

  /** @param {string} activeId */
  function markActive(activeId) {
    for (const a of scroll.querySelectorAll('a.side-link')) {
      const isActive = activeId ? /** @type {HTMLElement} */ (a).dataset.tool === activeId : a.id === 'sideAllTools' && current?.kind === 'home';
      if (isActive) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
  }

  function syncCollapseButton() {
    const collapsed = prefs.value.sidebar.collapsed;
    collapseBtn.replaceChildren(icon(collapsed ? 'panel-left-open' : 'panel-left-close'));
    const label = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
    collapseBtn.setAttribute('aria-label', label);
    collapseBtn.setAttribute('data-tooltip', label);
    collapseBtn.setAttribute('data-tooltip-pos', 'right');
  }

  /* ---------------- Preferences reactions ---------------- */
  prefs.subscribe((key) => {
    applyDocumentPrefs(prefs.value);
    if (key === 'theme' || key === '*') themeMenu.button.replaceChildren(icon(themeIcon(prefs.value.theme)));
    if (key === 'sidebar' || key === '*') { syncMenuButton(); syncCollapseButton(); }
    if (key === 'favorites' || key === 'recent' || key === '*') renderSidebar();
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (prefs.value.theme === 'system') applyDocumentPrefs(prefs.value); });

  syncMenuButton();
  syncCollapseButton();
  syncDrawerA11y();

  return {
    main,
    /** @param {Route} route */
    setRoute(route) {
      const prevCat = current && current.kind === 'tool' ? current.entry.category : '';
      current = route;
      const cat = route.kind === 'tool' ? route.entry.category : '';
      if (root.dataset.drawer === 'open') setDrawer(false);
      // Re-render only when the expanded category set changes; otherwise just move the highlight.
      if (!scroll.childElementCount || cat !== prevCat) renderSidebar();
      else markActive(route.kind === 'tool' ? route.entry.id : '');
    },
    /** @param {'' | 'ok' | 'error' | 'busy'} kind @param {string} message */
    setStatus(kind, message) {
      statusEl.className = 'status' + (kind ? ' ' + kind : '');
      statusEl.textContent = message;
    },
  };
}
