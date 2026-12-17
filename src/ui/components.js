// @ts-check
/**
 * Reusable UI components (DOM builders). Tools compose these instead of writing markup
 * by hand, so every tool shares the same controls, spacing and states.
 */
import { h, icon } from './dom.js';

/**
 * @param {{ label: string, id?: string, icon?: string, variant?: 'primary' | 'danger' | 'ghost', size?: 'sm', title?: string, onClick?: (e: MouseEvent) => void, disabled?: boolean, iconOnly?: boolean }} o
 */
export function button(o) {
  const cls = ['btn', o.variant, o.size].filter(Boolean).join(' ');
  return h('button', {
    type: 'button', class: cls, id: o.id, title: o.title, disabled: o.disabled,
    'aria-label': o.iconOnly ? o.label : null, onClick: o.onClick,
  }, o.icon ? icon(o.icon) : null, o.iconOnly ? null : o.label);
}

/** @param {{ label: string, icon: string, id?: string, onClick?: (e: MouseEvent) => void, size?: 'sm', pressed?: boolean, tooltipPos?: 'left' | 'right' }} o */
export function iconButton(o) {
  return h('button', {
    type: 'button', class: 'icon-btn' + (o.size ? ' ' + o.size : ''), id: o.id, 'aria-label': o.label, 'data-tooltip': o.label,
    'data-tooltip-pos': o.tooltipPos, 'aria-pressed': o.pressed === undefined ? null : String(o.pressed), onClick: o.onClick,
  }, icon(o.icon));
}

/**
 * @param {{ id: string, label?: string, options: { value: string, label: string }[], value?: string, onChange?: (v: string) => void, ariaLabel?: string }} o
 */
export function select(o) {
  const el = h('select', { class: 'select', id: o.id, 'aria-label': o.label ? null : o.ariaLabel },
    o.options.map((opt) => h('option', { value: opt.value, selected: opt.value === o.value }, opt.label)));
  if (o.onChange) el.addEventListener('change', () => o.onChange && o.onChange(el.value));
  return el;
}

/** @param {{ id: string, label: string, checked?: boolean, onChange?: (v: boolean) => void, title?: string }} o */
export function checkbox(o) {
  const input = h('input', { type: 'checkbox', id: o.id, checked: !!o.checked });
  if (o.onChange) input.addEventListener('change', () => o.onChange && o.onChange(input.checked));
  return h('label', { class: 'check', for: o.id, title: o.title }, input, o.label);
}

/**
 * Labelled field wrapper.
 * @param {{ label: string, for?: string, hint?: string, id?: string }} o
 * @param {...Node} controls
 */
export function field(o, ...controls) {
  return h('div', { class: 'field', id: o.id }, h('label', { for: o.for }, o.label), ...controls, o.hint ? h('span', { class: 'hint' }, o.hint) : null);
}

/**
 * @param {'info' | 'warn' | 'error' | 'ok' | ''} kind
 * @param {string | Node} content
 * @param {{ id?: string }} [o]
 */
export function notice(kind, content, o = {}) {
  const ico = { info: 'info', warn: 'triangle-alert', error: 'circle-alert', ok: 'check' }[kind || 'info'] || 'info';
  return h('div', { class: 'notice' + (kind ? ' ' + kind : ''), id: o.id, role: kind === 'error' ? 'alert' : null }, icon(ico), h('div', null, content));
}

/**
 * Panel with a head (title, meta, actions) and a body.
 * @param {{ title: string, id?: string, titleId?: string, meta?: boolean, actions?: Node[], body?: HTMLElement, flush?: boolean, tag?: 'section' | 'div' }} o
 */
export function panel(o) {
  const titleId = o.titleId || (o.id ? o.id + 'Title' : undefined);
  const meta = o.meta ? h('span', { class: 'meta', id: o.id ? o.id + 'Meta' : undefined }) : null;
  const head = h('div', { class: 'panel-head' }, h('h2', { id: titleId }, o.title), meta,
    o.actions && o.actions.length ? h('div', { class: 'actions' }, ...o.actions) : null);
  const body = o.body || h('div', { class: 'panel-body' + (o.flush ? ' flush' : '') });
  const el = h(o.tag || 'section', { class: 'panel', id: o.id, 'aria-labelledby': titleId }, head, body);
  return { el, head, body, meta, title: /** @type {HTMLElement} */ (head.firstChild) };
}

/**
 * Accessible tabs (roving tabindex, arrow keys).
 * @param {{ id: string, label: string, tabs: { id: string, label: string }[], selected?: string, onSelect: (id: string) => void }} o
 */
export function tabs(o) {
  const list = h('div', { class: 'tabs', role: 'tablist', 'aria-label': o.label, id: o.id });
  const buttons = o.tabs.map((t) => h('button', {
    type: 'button', role: 'tab', id: o.id + '-' + t.id, 'aria-selected': String(t.id === (o.selected || o.tabs[0].id)),
    tabindex: t.id === (o.selected || o.tabs[0].id) ? '0' : '-1', 'data-tab': t.id,
    onClick: () => selectTab(t.id),
  }, t.label));
  /** @param {string} id */
  function selectTab(id) {
    for (const b of buttons) {
      const on = b.dataset.tab === id;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    }
    o.onSelect(id);
  }
  list.addEventListener('keydown', (e) => {
    const i = buttons.indexOf(/** @type {any} */ (document.activeElement));
    if (i < 0) return;
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = buttons[(i + d + buttons.length) % buttons.length];
    next.focus();
    selectTab(/** @type {string} */ (next.dataset.tab));
  });
  list.append(...buttons);
  return { el: list, select: selectTab };
}

/**
 * Keyboard-accessible drop zone that also opens the file picker.
 * @param {{ id?: string, title: string, hint?: string, onActivate: () => void }} o
 */
export function dropzone(o) {
  const el = h('div', { class: 'dropzone', id: o.id, role: 'button', tabindex: '0', 'aria-label': o.title + (o.hint ? '. ' + o.hint : '') },
    icon('upload'), h('strong', null, o.title), o.hint ? h('span', { class: 'hint' }, o.hint) : null);
  el.addEventListener('click', o.onActivate);
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o.onActivate(); } });
  return el;
}

/** @param {{ name: string, size: string, id?: string }} o @param {Node} [action] */
export function fileInfo(o, action) {
  return h('div', { class: 'file-info', id: o.id }, icon('file'), h('span', { class: 'name', title: o.name }, o.name), h('span', { class: 'size' }, o.size), action || null);
}

/** @param {{ id?: string, label: string }} o */
export function progress(o) {
  const bar = h('span');
  const el = h('div', { class: 'progress', id: o.id, role: 'progressbar', 'aria-label': o.label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, bar);
  return {
    el,
    /** @param {number} fraction 0..1 */
    set(fraction) {
      const pct = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
      bar.style.width = pct + '%';
      el.setAttribute('aria-valuenow', String(pct));
    },
  };
}

/**
 * Key/value table. Values are text (or nodes); never HTML strings.
 * @param {[string, string | Node, { mono?: boolean, id?: string }?][]} rows
 * @param {{ id?: string, label?: string }} [o]
 */
export function kvTable(rows, o = {}) {
  return h('table', { class: 'kv', id: o.id, 'aria-label': o.label },
    h('tbody', null, rows.map(([k, v, opt]) => h('tr', { id: opt && opt.id }, h('th', { scope: 'row' }, k), h('td', { class: opt && opt.mono ? 'mono' : null }, v)))));
}

/** @param {{ icon?: string, title: string, text?: string, id?: string, error?: boolean }} o @param {Node} [action] */
export function emptyState(o, action) {
  return h('div', { class: 'empty-state' + (o.error ? ' error' : ''), id: o.id }, icon(o.icon || 'info'), h('strong', null, o.title), o.text ? h('span', null, o.text) : null, action || null);
}

/** @param {string} [text] */
export function loading(text = 'Loading…') {
  return h('div', { class: 'loading', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), text);
}
