// @ts-check
/**
 * Accessible menu button (WAI-ARIA menu pattern): a button that opens a popover list of
 * menu items. Arrow keys move, Enter/Space choose, Escape closes and returns focus.
 * Used by the theme switcher and the layout selector.
 */
import { h, icon } from './dom.js';

/**
 * @typedef {{ type?: 'radio' | 'item' | 'separator', label?: string, icon?: string, value?: string, checked?: boolean, id?: string }} MenuItem
 *
 * @param {{ label: string, icon?: string, text?: string, items: () => MenuItem[], onSelect: (item: MenuItem) => void, align?: 'left' | 'right', id?: string, className?: string }} opts
 */
export function createMenuButton(opts) {
  const menuId = (opts.id || 'menu-' + Math.random().toString(36).slice(2, 8)) + '-list';
  const button = h('button', {
    type: 'button',
    class: opts.className || 'icon-btn',
    'aria-haspopup': 'menu',
    'aria-expanded': 'false',
    'aria-controls': menuId,
    'aria-label': opts.label,
    'data-tooltip': opts.text ? null : opts.label,
    'data-tooltip-pos': opts.align === 'right' ? 'left' : null,
    id: opts.id || null,
  }, opts.icon ? icon(opts.icon) : null, opts.text || null, opts.text ? icon('chevron-down') : null);
  const wrap = h('div', { class: 'menu-wrap', style: { position: 'relative', display: 'inline-flex' } }, button);
  /** @type {HTMLElement | null} */
  let list = null;

  function items() { return list ? /** @type {HTMLElement[]} */ ([...list.querySelectorAll('[role^="menuitem"]')]) : []; }

  function close(focusButton = true) {
    if (!list) return;
    list.remove();
    list = null;
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onOutside, true);
    if (focusButton) button.focus();
  }

  /** @param {Event} e */
  function onOutside(e) {
    if (!wrap.contains(/** @type {Node} */ (e.target))) close(false);
  }

  function open() {
    if (list) return;
    list = h('ul', { class: 'menu', role: 'menu', id: menuId, 'aria-label': opts.label, style: opts.align === 'right' ? { right: '0', top: 'calc(100% + 4px)' } : { left: '0', top: 'calc(100% + 4px)' } });
    for (const it of opts.items()) {
      if (it.type === 'separator') { list.append(h('li', { class: 'menu-sep', role: 'separator' })); continue; }
      const radio = it.type === 'radio';
      const btn = h('button', {
        type: 'button',
        role: radio ? 'menuitemradio' : 'menuitem',
        'aria-checked': radio ? String(!!it.checked) : null,
        tabindex: '-1',
        'data-value': it.value || null,
        id: it.id || null,
        onClick: () => { close(); opts.onSelect(it); },
      }, it.icon ? icon(it.icon) : null, h('span', null, it.label || ''), radio ? icon('check', 'check-mark') : null);
      list.append(h('li', { role: 'none' }, btn));
    }
    list.addEventListener('keydown', (e) => {
      const all = items();
      const i = all.indexOf(/** @type {HTMLElement} */ (document.activeElement));
      if (e.key === 'ArrowDown') { e.preventDefault(); all[(i + 1) % all.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); all[(i - 1 + all.length) % all.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); all[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); all[all.length - 1].focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'Tab') close(false);
    });
    wrap.append(list);
    button.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onOutside, true);
    const all = items();
    (all.find((b) => b.getAttribute('aria-checked') === 'true') || all[0])?.focus();
  }

  button.addEventListener('click', () => (list ? close() : open()));
  button.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); }
  });

  return { el: wrap, button, close };
}
