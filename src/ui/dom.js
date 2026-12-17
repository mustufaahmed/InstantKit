// @ts-check
/**
 * Minimal DOM helpers. `h()` builds elements safely: strings become text nodes, never HTML.
 */
import { ICON_PATHS } from './icons.generated.js';

/**
 * @typedef {Record<string, any>} Attrs
 * @typedef {Node | string | number | null | undefined | false} Child
 */

/**
 * Create an element. Attribute keys: `class`, `dataset` (object), `style` (object),
 * `on<Event>` (listener), boolean `hidden`/`disabled`/etc., anything else via setAttribute.
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Attrs | null} [attrs]
 * @param {...(Child | Child[])} children
 * @returns {HTMLElementTagNameMap[K]}
 */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'style') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

/** @param {Node} el @param {(Child | Child[])[]} children */
export function append(el, children) {
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  }
  return el;
}

/**
 * Inline SVG icon (paths come from the generated, trusted icon set).
 * @param {string} name
 * @param {string} [cls]
 */
export function icon(name, cls) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', 'icon' + (cls ? ' ' + cls : ''));
  svg.innerHTML = ICON_PATHS[name] || ICON_PATHS.file;
  return svg;
}

/** Escape text for the few places that build HTML strings (large tables, highlighting). @param {unknown} s */
export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => /** @type {Record<string,string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** Element by id within a root (tools use ids; only one tool is mounted at a time). @param {ParentNode} root @param {string} id */
export function byId(root, id) {
  const el = root.querySelector('#' + CSS.escape(id));
  if (!el) throw new Error('Missing element #' + id);
  return /** @type {HTMLElement} */ (el);
}

/** Run fn when the browser is idle (or soon); it receives the IdleDeadline when available. @param {(deadline?: IdleDeadline) => void} fn */
export function whenIdle(fn) {
  const w = /** @type {any} */ (window);
  if (w.requestIdleCallback) w.requestIdleCallback(fn, { timeout: 2000 });
  else setTimeout(() => fn(undefined), 300);
}

/** Is a modifier-click / new-tab intent? @param {MouseEvent} e */
export function isModifiedClick(e) {
  return e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const modKeyLabel = isMac ? '\u2318' : 'Ctrl';
