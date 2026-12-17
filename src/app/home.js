// @ts-check
/**
 * All Tools directory (home page): intro, search, category filters, recently used,
 * favorites and categorized card grids, all generated from the registry.
 * Search and filters run locally on every keystroke; the URL (?q=, ?category=) is kept
 * in sync with replaceState so a filtered listing is linkable.
 * Large registries: each category grid shows CARD_LIMIT cards until "Show all" is used,
 * and search results are capped, so the DOM stays small with hundreds of tools.
 */
import { h, icon } from '../ui/dom.js';
import { SITE } from '../config/site.js';

const CARD_LIMIT = 12;
const RESULT_LIMIT = 60;

/**
 * @typedef {import('../registry/types.js').ToolEntry} ToolEntry
 * @param {{ registry: import('../registry/index.js').Registry, prefs: import('./prefs.js').PrefStore, routes: ReturnType<typeof import('./router.js').createRoutes>, index: ReturnType<typeof import('./search.js').createSearchIndex>, setStatus: (k: '' | 'ok' | 'error' | 'busy', m: string) => void }} deps
 */
export function createHome({ registry, prefs, routes, index, setStatus }) {
  /**
   * Render the directory into `view`. Returns a cleanup function.
   * @param {HTMLElement} view
   * @param {{ category: string, query: string }} state
   */
  function mount(view, state) {
    const ac = new AbortController();
    let category = state.category;
    let query = state.query;
    /** @type {Set<string>} categories expanded past CARD_LIMIT */
    const expanded = new Set();

    const input = h('input', {
      type: 'search', id: 'homeSearch', placeholder: 'Search ' + registry.tools.length + ' tools by name, purpose or keyword…',
      'aria-label': 'Search tools', autocomplete: 'off', spellcheck: 'false', value: query,
    });
    const clearBtn = h('button', { type: 'button', class: 'icon-btn sm', 'aria-label': 'Clear search', hidden: !query, onClick: () => { input.value = ''; onQuery(); input.focus(); } }, icon('x'));
    const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by category', id: 'categoryChips' });
    const results = h('div', { class: 'home-results', id: 'homeResults', 'aria-live': 'polite' });

    view.replaceChildren(h('div', { class: 'home' }, h('div', { class: 'home-inner' },
      h('div', { class: 'home-intro' },
        h('h1', { tabindex: '-1' }, 'All tools'),
        h('p', null, SITE.tagline)),
      h('label', { class: 'home-search' }, icon('search'), input, clearBtn),
      chips,
      results,
      h('p', { class: 'privacy-note' }, icon('shield-check'), SITE.privacy),
    )));

    function renderChips() {
      const all = [{ id: '', name: 'All', count: registry.tools.length }, ...registry.categories.map((c) => ({ id: c.id, name: c.name, count: (registry.toolsByCategory.get(c.id) || []).length }))];
      chips.replaceChildren(...all.map((c) => h('button', {
        type: 'button', class: 'chip', 'aria-pressed': String(c.id === category), 'data-category': c.id,
        onClick: () => { category = c.id; syncUrl(); renderChips(); renderResults(); },
      }, c.name, h('span', { class: 'count' }, String(c.count)))));
    }

    /** @param {ToolEntry} t */
    function card(t) {
      const fav = prefs.isFavorite(t.id);
      return h('li', null, h('div', { class: 'tool-card', 'data-tool': t.id },
        h('span', { class: 'tool-icon' }, icon(t.icon)),
        h('a', { class: 'tool-link', href: routes.toolHref(t) }, t.name),
        h('button', {
          type: 'button', class: 'icon-btn sm fav-btn', 'aria-pressed': String(fav),
          'aria-label': (fav ? 'Remove ' : 'Add ') + t.name + (fav ? ' from favorites' : ' to favorites'),
          'data-tooltip': fav ? 'Remove from favorites' : 'Add to favorites', 'data-tooltip-pos': 'left',
          onClick: () => { const on = prefs.toggleFavorite(t.id); setStatus('ok', (on ? 'Added ' : 'Removed ') + t.name + (on ? ' to favorites' : ' from favorites')); },
        }, icon('star')),
        h('p', null, t.description)));
    }

    /** @param {string} id @param {string} title @param {string} ico @param {ToolEntry[]} tools @param {{ limit?: number, more?: () => void, extra?: Node }} [o] */
    function section(id, title, ico, tools, o = {}) {
      const shown = o.limit ? tools.slice(0, o.limit) : tools;
      const headId = 'h-' + id;
      return h('section', { class: 'home-section', id: 'section-' + id, 'aria-labelledby': headId },
        h('div', { class: 'home-section-head' }, icon(ico), h('h2', { id: headId }, title), h('span', { class: 'count' }, String(tools.length)),
          o.more && tools.length > shown.length ? h('button', { type: 'button', class: 'btn ghost sm', onClick: o.more }, 'Show all ' + tools.length) : null,
          o.extra || null),
        h('ul', { class: 'tool-grid' }, shown.map(card)));
    }

    function renderResults() {
      const t0 = performance.now();
      const p = prefs.value;
      /** @type {Node[]} */
      const out = [];
      const q = query.trim();
      if (q) {
        const ts = performance.now();
        const found = index.search(q, { category: category || undefined });
        results.dataset.searchMs = (performance.now() - ts).toFixed(2);
        const catName = category ? registry.categoryById.get(category)?.name : '';
        if (found.length) {
          out.push(section('results', 'Results for \u201c' + q + '\u201d' + (catName ? ' in ' + catName : ''), 'search', found, { limit: RESULT_LIMIT }));
        } else {
          out.push(h('div', { class: 'empty-state', id: 'emptyResults' }, icon('search-x'),
            h('strong', null, 'No tools match \u201c' + q + '\u201d' + (catName ? ' in ' + catName : '')),
            h('span', null, 'Try a shorter or different word, or search all categories.'),
            h('div', { style: { display: 'flex', gap: '8px' } },
              h('button', { type: 'button', class: 'btn sm', onClick: () => { input.value = ''; onQuery(); input.focus(); } }, 'Clear search'),
              category ? h('button', { type: 'button', class: 'btn sm', onClick: () => { category = ''; syncUrl(); renderChips(); renderResults(); } }, 'Search all categories') : null)));
        }
      } else {
        if (!category) {
          const recent = p.recent.map((id) => registry.byId.get(id)).filter(Boolean).slice(0, 6);
          if (recent.length) {
            out.push(section('recent', 'Recently used', 'history', /** @type {ToolEntry[]} */ (recent), {
              extra: h('button', { type: 'button', class: 'btn ghost sm', onClick: () => { prefs.reset('recent'); setStatus('ok', 'Recently used list cleared'); } }, 'Clear'),
            }));
          }
          const favs = p.favorites.map((id) => registry.byId.get(id)).filter(Boolean);
          if (favs.length) out.push(section('favorites', 'Favorites', 'star', /** @type {ToolEntry[]} */ (favs)));
        }
        for (const c of registry.categories) {
          if (category && c.id !== category) continue;
          const tools = registry.toolsByCategory.get(c.id) || [];
          const limit = category || expanded.has(c.id) ? undefined : CARD_LIMIT;
          out.push(section(c.id, c.name, c.icon, tools, { limit, more: () => { expanded.add(c.id); renderResults(); } }));
        }
      }
      results.replaceChildren(...out);
      results.dataset.renderMs = (performance.now() - t0).toFixed(2);
    }

    function syncUrl() {
      const href = routes.homeHref({ category, q: query.trim() });
      const url = new URL(href, location.href);
      if (url.href !== location.href) history.replaceState(null, '', url.href);
    }

    function onQuery() {
      query = input.value;
      clearBtn.hidden = !query;
      syncUrl();
      renderResults();
    }

    input.addEventListener('input', onQuery, { signal: ac.signal });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && input.value) { e.stopPropagation(); input.value = ''; onQuery(); }
      if (e.key === 'Enter') {
        const first = /** @type {HTMLAnchorElement | null} */ (results.querySelector('a.tool-link'));
        if (first && query.trim()) first.click();
      }
    }, { signal: ac.signal });
    // "/" focuses the search box on the directory.
    document.addEventListener('keydown', (e) => {
      const t = /** @type {HTMLElement} */ (e.target);
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !(t.closest('input, textarea, select, [contenteditable]'))) { e.preventDefault(); input.focus(); }
    }, { signal: ac.signal });
    prefs.subscribe((key) => { if (key === 'favorites' || key === 'recent' || key === '*') renderResults(); }, ac.signal);

    renderChips();
    renderResults();
    return {
      /** Apply a new state when navigating between home URLs (e.g. category links). @param {{ category: string, query: string }} s */
      update(s) {
        category = s.category; query = s.query; input.value = query; clearBtn.hidden = !query;
        renderChips(); renderResults();
      },
      unmount() { ac.abort(); },
    };
  }

  return { mount };
}
