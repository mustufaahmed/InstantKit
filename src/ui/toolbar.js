// @ts-check
/**
 * The single toolbar component. One action configuration renders one set of controls;
 * orientation (vertical / horizontal) is only a data attribute, so switching layouts
 * never re-creates controls or loses their state.
 */
import { h, icon } from './dom.js';

/**
 * @typedef {{ type: 'button', id: string, label: string, icon?: string, variant?: 'primary' | 'danger' | 'ghost', title?: string, onClick: (e: MouseEvent) => void }} ToolbarButton
 * @typedef {{ type: 'select', id: string, label: string, options: { value: string, label: string }[], value?: string, onChange?: (v: string) => void }} ToolbarSelect
 * @typedef {{ type: 'checkbox', id: string, label: string, checked?: boolean, title?: string, onChange?: (v: boolean) => void }} ToolbarCheckbox
 * @typedef {{ type: 'custom', el: HTMLElement }} ToolbarCustom
 * @typedef {ToolbarButton | ToolbarSelect | ToolbarCheckbox | ToolbarCustom} ToolbarItem
 * @typedef {{ label: string, items: ToolbarItem[] }} ToolbarGroup
 */

/**
 * @param {ToolbarGroup[]} groups
 * @param {{ label?: string, id?: string }} [o]
 */
export function createToolbar(groups, o = {}) {
  const el = h('div', { class: 'toolbar', role: 'group', 'aria-label': o.label || 'Actions', id: o.id || 'toolbar', 'data-orientation': 'vertical' });
  for (const g of groups) {
    const group = h('div', { class: 'toolbar-group', role: 'group', 'aria-label': g.label });
    for (const it of g.items) group.append(renderItem(it));
    el.append(group);
  }
  return {
    el,
    /** @param {'vertical' | 'horizontal'} orientation */
    setOrientation(orientation) { el.dataset.orientation = orientation; },
    /** @param {string} id @returns {any} */
    get(id) {
      const found = el.querySelector('#' + CSS.escape(id));
      if (!found) throw new Error('Toolbar has no control #' + id);
      return found;
    },
  };
}

/** @param {ToolbarItem} it */
function renderItem(it) {
  switch (it.type) {
    case 'button':
      return h('button', {
        type: 'button', id: it.id, class: 'btn' + (it.variant ? ' ' + it.variant : ''), title: it.title, onClick: it.onClick,
      }, it.icon ? icon(it.icon) : null, h('span', null, it.label));
    case 'select': {
      const sel = h('select', { class: 'select', id: it.id }, it.options.map((opt) => h('option', { value: opt.value, selected: opt.value === it.value }, opt.label)));
      if (it.onChange) { const fn = it.onChange; sel.addEventListener('change', () => fn(sel.value)); }
      return h('div', { class: 'toolbar-item' }, h('label', { for: it.id }, it.label), sel);
    }
    case 'checkbox': {
      const input = h('input', { type: 'checkbox', id: it.id, checked: !!it.checked });
      if (it.onChange) { const fn = it.onChange; input.addEventListener('change', () => fn(input.checked)); }
      return h('label', { class: 'check', for: it.id, title: it.title }, input, it.label);
    }
    case 'custom':
      return it.el;
    default:
      throw new Error('Unknown toolbar item');
  }
}
