// @ts-check
/**
 * Global tool search (command palette), opened with Ctrl/Cmd+K or the header search.
 * ARIA combobox + listbox; arrow keys move, Enter opens, Escape closes.
 * With an empty query it shows related tools (on a tool page), recents and favorites.
 */
import { h, icon } from '../ui/dom.js';
import { relatedTools } from '../registry/index.js';

/**
 * @typedef {import('../registry/types.js').ToolEntry} ToolEntry
 * @param {{ registry: import('../registry/index.js').Registry, prefs: import('./prefs.js').PrefStore, routes: ReturnType<typeof import('./router.js').createRoutes>, index: ReturnType<typeof import('./search.js').createSearchIndex>, navigate: (href: string) => void, currentTool: () => ToolEntry | null }} deps
 */
export function createPalette({ registry, prefs, routes, index, navigate, currentTool }) {
  const input = h('input', {
    type: 'text', id: 'paletteInput', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'paletteList',
    'aria-autocomplete': 'list', 'aria-label': 'Search tools', placeholder: 'Search tools…', autocomplete: 'off', spellcheck: 'false',
  });
  const list = h('ul', { class: 'palette-results', id: 'paletteList', role: 'listbox', 'aria-label': 'Tools' });
  const dialog = h('dialog', { class: 'dialog palette', id: 'palette', 'aria-label': 'Search tools' },
    h('div', { class: 'palette-input' }, icon('search'), input, h('button', { type: 'button', class: 'icon-btn sm', 'aria-label': 'Close', onClick: () => dialog.close() }, icon('x'))),
    list,
    h('div', { class: 'palette-foot' }, h('span', null, h('kbd', null, '\u2191'), ' ', h('kbd', null, '\u2193'), ' to move'), h('span', null, h('kbd', null, 'Enter'), ' to open'), h('span', null, h('kbd', null, 'Esc'), ' to close')));
  document.body.append(dialog);

  /** @type {ToolEntry[]} */
  let shown = [];
  let active = 0;
  /** @type {HTMLElement | null} */
  let returnFocus = null;

  function render() {
    const q = input.value.trim();
    /** @type {{ title: string, tools: ToolEntry[] }[]} */
    const groups = [];
    if (q) {
      groups.push({ title: 'Tools', tools: index.search(q, { limit: 50 }) });
    } else {
      const cur = currentTool();
      if (cur) groups.push({ title: 'Related to ' + cur.name, tools: relatedTools(registry, cur, 4) });
      const ids = prefs.value.recent.filter((id) => !cur || id !== cur.id);
      groups.push({ title: 'Recently used', tools: /** @type {ToolEntry[]} */ (ids.map((id) => registry.byId.get(id)).filter(Boolean).slice(0, 5)) });
      groups.push({ title: 'Favorites', tools: /** @type {ToolEntry[]} */ (prefs.value.favorites.map((id) => registry.byId.get(id)).filter(Boolean).slice(0, 8)) });
      if (groups.every((g) => !g.tools.length)) groups.push({ title: 'All tools', tools: registry.tools.slice(0, 12) });
    }
    const seen = new Set();
    shown = [];
    /** @type {Node[]} */
    const nodes = [];
    for (const g of groups) {
      const tools = g.tools.filter((t) => !seen.has(t.id));
      if (!tools.length) continue;
      nodes.push(h('li', { class: 'palette-group', role: 'presentation' }, g.title));
      for (const t of tools) {
        seen.add(t.id);
        const i = shown.length;
        shown.push(t);
        nodes.push(h('li', {
          class: 'palette-item', role: 'option', id: 'pal-opt-' + i, 'aria-selected': 'false', 'data-tool': t.id,
          onClick: () => choose(i),
          onMousemove: () => { if (active !== i) select(i); },
        }, h('span', { class: 'tool-icon sm' }, icon(t.icon)),
          h('span', { class: 'text' }, h('span', { class: 'name' }, t.name), h('span', { class: 'desc' }, t.description)),
          h('span', { class: 'cat' }, registry.categoryById.get(t.category)?.name || '')));
      }
    }
    if (!shown.length) {
      nodes.push(h('li', { class: 'empty-state', role: 'presentation' }, icon('search-x'), h('strong', null, 'No tools match \u201c' + q + '\u201d'), h('span', null, 'Try another word, such as \u201cformat\u201d, \u201cencode\u201d or \u201cdate\u201d.')));
    }
    list.replaceChildren(...nodes);
    select(0);
  }

  /** @param {number} i */
  function select(i) {
    list.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
    active = Math.max(0, Math.min(i, shown.length - 1));
    const el = list.querySelector('#pal-opt-' + active);
    if (el) {
      el.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', el.id);
      el.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  /** @param {number} i */
  function choose(i) {
    const t = shown[i];
    if (!t) return;
    returnFocus = null;
    dialog.close();
    navigate(routes.toolHref(t));
  }

  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); select((active + 1) % Math.max(1, shown.length)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); select((active - 1 + shown.length) % Math.max(1, shown.length)); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(active); }
  });
  dialog.addEventListener('close', () => { if (returnFocus) returnFocus.focus(); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // backdrop

  return {
    open() {
      if (dialog.open) { input.select(); return; }
      returnFocus = /** @type {HTMLElement | null} */ (document.activeElement);
      input.value = '';
      render();
      dialog.showModal();
      input.focus();
    },
  };
}
