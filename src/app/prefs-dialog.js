// @ts-check
/**
 * Preferences dialog (lazy-loaded on first open). Every control writes through the
 * central preference store; changes apply immediately.
 */
import { h, icon } from '../ui/dom.js';
import { FONT_SIZES } from './prefs.js';

/**
 * @param {{ prefs: import('./prefs.js').PrefStore, setStatus: (k: '' | 'ok' | 'error' | 'busy', m: string) => void }} deps
 */
export function createPreferencesDialog({ prefs, setStatus }) {
  const body = h('div', { class: 'dialog-body' });
  const dialog = h('dialog', { class: 'dialog', id: 'prefsDialog', 'aria-labelledby': 'prefsTitle' },
    h('div', { class: 'dialog-head' }, h('h2', { id: 'prefsTitle' }, 'Preferences'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close preferences', onClick: () => dialog.close() }, icon('x'))),
    body,
    h('div', { class: 'dialog-foot' },
      h('button', { type: 'button', class: 'btn danger', id: 'prefResetAll', style: { marginRight: 'auto' }, onClick: () => {
        prefs.resetAll();
        setStatus('ok', 'All preferences reset to defaults');
      } }, icon('rotate-ccw'), 'Reset all'),
      h('button', { type: 'button', class: 'btn primary', onClick: () => dialog.close() }, 'Done')));
  document.body.append(dialog);
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

  /**
   * Segmented control (radio group semantics).
   * @param {string} id @param {string} label @param {{ value: string, label: string, icon?: string }[]} options @param {string} value @param {(v: string) => void} onChange
   */
  function segmented(id, label, options, value, onChange) {
    const group = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label, id });
    const buttons = options.map((o) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(o.value === value), 'data-value': o.value, tabindex: o.value === value ? '0' : '-1',
      onClick: () => onChange(o.value),
    }, o.icon ? icon(o.icon) : null, o.label));
    group.addEventListener('keydown', (e) => {
      const i = buttons.findIndex((b) => b === document.activeElement);
      if (i < 0) return;
      const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      const next = buttons[(i + d + buttons.length) % buttons.length];
      next.focus();
      next.click();
    });
    group.append(...buttons);
    return group;
  }

  /** @param {string} id @param {string} label @param {boolean} checked @param {(v: boolean) => void} onChange */
  function checkbox(id, label, checked, onChange) {
    const input = h('input', { type: 'checkbox', id, checked });
    input.addEventListener('change', () => onChange(input.checked));
    return h('label', { class: 'check', for: id }, input, label);
  }

  /** @param {string} label @param {Node} control */
  const row = (label, control) => h('div', { class: 'pref-row' }, h('span', null, label), control);

  function render() {
    const p = prefs.value;
    const overrides = Object.keys(p.toolLayouts).length;
    const panels = Object.keys(p.panels).length;
    const fontSel = h('select', { class: 'select', id: 'prefFontSize', 'aria-label': 'Editor font size' },
      ...FONT_SIZES.map((s) => h('option', { value: String(s), selected: s === p.editor.fontSize }, s + ' px')));
    fontSel.addEventListener('change', () => prefs.update('editor', (q) => { q.editor.fontSize = Number(fontSel.value); }));

    body.replaceChildren(
      h('section', { class: 'pref-section' }, h('h3', null, 'Appearance'),
        row('Theme', segmented('prefTheme', 'Theme', [
          { value: 'light', label: 'Light', icon: 'sun' }, { value: 'dark', label: 'Dark', icon: 'moon' }, { value: 'system', label: 'System', icon: 'monitor' },
        ], p.theme, (v) => prefs.update('theme', (q) => { q.theme = /** @type {any} */ (v); })))),

      h('section', { class: 'pref-section' }, h('h3', null, 'Workspace'),
        row('Toolbar position', segmented('prefToolbar', 'Toolbar position', [
          { value: 'vertical', label: 'Vertical', icon: 'columns-3' }, { value: 'horizontal', label: 'Horizontal', icon: 'panel-top' },
        ], p.toolbar, (v) => prefs.update('toolbar', (q) => { q.toolbar = /** @type {any} */ (v); }))),
        h('p', { class: 'hint' }, 'Used by tools that support both toolbars, unless a tool has its own layout chosen. Narrow screens adapt automatically.'),
        row(overrides ? overrides + ' tool' + (overrides === 1 ? ' has' : 's have') + ' a custom layout' : 'No tool has a custom layout',
          h('button', { type: 'button', class: 'btn sm', id: 'prefResetLayouts', disabled: !overrides, onClick: () => { prefs.reset('toolLayouts'); setStatus('ok', 'Tool layouts reset'); } }, 'Reset layouts')),
        row(panels ? panels + ' resized panel' + (panels === 1 ? '' : 's') : 'Panel sizes are default',
          h('button', { type: 'button', class: 'btn sm', id: 'prefResetPanels', disabled: !panels, onClick: () => { prefs.reset('panels'); setStatus('ok', 'Panel sizes reset'); } }, 'Reset panel sizes')),
        row('Sidebar', checkbox('prefSidebarCollapsed', 'Collapsed to icons', p.sidebar.collapsed, (v) => prefs.update('sidebar', (q) => { q.sidebar.collapsed = v; })))),

      h('section', { class: 'pref-section' }, h('h3', null, 'Editor'),
        row('Font size', fontSel),
        row('Word wrap', checkbox('prefWrap', 'Wrap long lines', p.editor.wrap, (v) => prefs.update('editor', (q) => { q.editor.wrap = v; }))),
        row('Line numbers', checkbox('prefLines', 'Show line numbers', p.editor.lineNumbers, (v) => prefs.update('editor', (q) => { q.editor.lineNumbers = v; }))),
        row('', h('button', { type: 'button', class: 'btn sm', id: 'prefResetEditor', onClick: () => { prefs.reset('editor'); setStatus('ok', 'Editor preferences reset'); } }, 'Reset editor'))),

      h('section', { class: 'pref-section' }, h('h3', null, 'Your lists'),
        row(p.favorites.length + ' favorite' + (p.favorites.length === 1 ? '' : 's'),
          h('button', { type: 'button', class: 'btn sm', id: 'prefClearFavorites', disabled: !p.favorites.length, onClick: () => { prefs.reset('favorites'); setStatus('ok', 'Favorites cleared'); } }, 'Clear favorites')),
        row(p.recent.length + ' recently used',
          h('button', { type: 'button', class: 'btn sm', id: 'prefClearRecent', disabled: !p.recent.length, onClick: () => { prefs.reset('recent'); setStatus('ok', 'Recently used cleared'); } }, 'Clear recent'))),

      h('p', { class: 'notice info' }, icon('info'), h('span', null,
        prefs.persistent
          ? 'Preferences are saved in this browser only. Tool inputs, results and files are never saved.'
          : 'This browser blocks local storage, so preferences last only for this visit. Tool inputs are never saved.')),
    );
  }

  // Re-render on any change while open, keeping keyboard focus on the same control.
  prefs.subscribe(() => {
    if (!dialog.open) return;
    const act = /** @type {HTMLElement | null} */ (document.activeElement);
    const holder = act && act.closest('[id]');
    const value = act && act.dataset ? act.dataset.value : undefined;
    render();
    if (!holder || !holder.id) return;
    const again = document.getElementById(holder.id);
    const target = value !== undefined && again ? again.querySelector('[data-value="' + CSS.escape(value) + '"]') : again;
    /** @type {HTMLElement | null} */ (target || again)?.focus();
  });

  return {
    open() {
      render();
      if (!dialog.open) dialog.showModal();
      /** @type {HTMLElement | null} */ (body.querySelector('[aria-checked="true"]'))?.focus();
    },
  };
}
