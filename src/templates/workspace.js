// @ts-check
/**
 * Shared workspace frame used by every template: a CSS grid whose arrangement is chosen by
 * data-layout. The layout is the user's preference (resolved by the tool host) adjusted to
 * the workspace's own width, so a narrow window, an open sidebar or a phone get a layout
 * that fits without the preference being changed. Switching layout only updates
 * attributes: controls and editors keep their state, selection and scroll position.
 */
import { h } from '../ui/dom.js';
import { WORKSPACE } from '../config/breakpoints.js';

/** Container width below which each template stacks its areas vertically. */
const STACK_BELOW = { io: WORKSPACE.stackedMax, compare: WORKSPACE.stackedMax, generator: 720, calculator: 720, file: 720, visual: 720 };

/**
 * @typedef {import('../registry/types.js').ToolContext} ToolContext
 * @typedef {ReturnType<typeof import('../ui/toolbar.js').createToolbar>} Toolbar
 *
 * @param {ToolContext} ctx
 * @param {{ template: import('../registry/types.js').TemplateId, toolbar?: Toolbar, a: HTMLElement, b?: HTMLElement, c?: HTMLElement, resizable?: boolean }} o
 */
export function createWorkspace(ctx, o) {
  const el = h('div', { class: 'ws ws-' + o.template, id: 'workspace', 'data-template': o.template });
  if (o.toolbar) el.append(h('div', { class: 'ws-area-toolbar' }, o.toolbar.el));
  el.append(wrapArea(o.a, 'a'));
  /** @type {ReturnType<typeof createResizer> | null} */
  let resizer = null;
  if (o.b) {
    if (o.resizable !== false) {
      resizer = createResizer(ctx, el, o.template);
      el.append(resizer.el);
    }
    el.append(wrapArea(o.b, 'b'));
  }
  if (o.c) el.append(wrapArea(o.c, 'c'));
  ctx.root.append(el);

  let effective = '';
  function apply() {
    const pref = ctx.layout(); // vertical | horizontal | default
    const width = ctx.root.clientWidth;
    let layout = pref;
    if (width && width < STACK_BELOW[o.template]) layout = 'stacked';
    else if (pref === 'vertical' && width && width < WORKSPACE.verticalMin) layout = 'horizontal';
    if (layout === effective) return;
    effective = layout;
    el.dataset.layout = layout;
    el.dataset.preferred = pref;
    if (o.toolbar) o.toolbar.setOrientation(layout === 'vertical' ? 'vertical' : 'horizontal');
    // Stacked layouts scroll the tool body; side-by-side layouts keep scrolling inside panels.
    if (layout === 'stacked') ctx.root.dataset.scroll = ''; else delete ctx.root.dataset.scroll;
    if (resizer) resizer.sync();
  }
  apply();
  ctx.onLayoutChange(apply);
  const ro = new ResizeObserver(apply);
  ro.observe(ctx.root);
  ctx.onCleanup(() => ro.disconnect());

  return { el, get layout() { return effective; } };
}

/** @param {HTMLElement} node @param {'a' | 'b' | 'c'} area */
function wrapArea(node, area) {
  node.classList.add('ws-area-' + area);
  return node;
}

/**
 * Accessible separator that resizes the two side-by-side areas (pointer drag, arrow keys,
 * Home/End, double-click or Enter to restore). The ratio is saved per tool and template.
 * @param {ToolContext} ctx @param {HTMLElement} ws @param {string} template
 */
function createResizer(ctx, ws, template) {
  const key = ctx.entry.id + ':' + template;
  const el = h('div', {
    class: 'resizer ws-area-rz', role: 'separator', tabindex: '0', 'aria-orientation': 'vertical',
    'aria-label': 'Resize panels', 'aria-valuemin': '10', 'aria-valuemax': '90', id: 'panelResizer',
    title: 'Drag to resize · double-click to reset',
  });
  const DEFAULT = template === 'generator' || template === 'file' ? 0.42 : template === 'visual' ? 0.3 : 0.5;

  function current() { return ctx.panels.get(key) ?? DEFAULT; }

  /** @param {number} r */
  function show(r) {
    ws.style.setProperty('--ws-a', r.toFixed(4) + 'fr');
    ws.style.setProperty('--ws-b', (1 - r).toFixed(4) + 'fr');
    el.setAttribute('aria-valuenow', String(Math.round(r * 100)));
    el.setAttribute('aria-valuetext', Math.round(r * 100) + '% / ' + Math.round((1 - r) * 100) + '%');
  }

  /** @param {number} r @param {boolean} [persist] */
  function set(r, persist = true) {
    r = Math.min(0.85, Math.max(0.15, r));
    show(r);
    if (persist) ctx.panels.set(key, r);
  }

  function reset() {
    ctx.panels.reset(key);
    show(DEFAULT);
  }

  /** Ratio from a pointer x position (the toolbar column, if any, is excluded). @param {number} x */
  function ratioAt(x) {
    const a = /** @type {HTMLElement} */ (ws.querySelector(':scope > .ws-area-a'));
    const b = /** @type {HTMLElement} */ (ws.querySelector(':scope > .ws-area-b'));
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    const total = ra.width + rb.width;
    const left = x - ra.left;
    return total > 0 ? left / total : 0.5;
  }

  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    el.classList.add('dragging');
    let last = current();
    /** @param {PointerEvent} ev */
    const move = (ev) => { last = Math.min(0.85, Math.max(0.15, ratioAt(ev.clientX))); show(last); };
    const up = () => {
      el.classList.remove('dragging');
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      set(last);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  });
  el.addEventListener('dblclick', reset);
  el.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    if (e.key === 'ArrowLeft') { e.preventDefault(); set(current() - step); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); set(current() + step); }
    else if (e.key === 'Home') { e.preventDefault(); set(0.15); }
    else if (e.key === 'End') { e.preventDefault(); set(0.85); }
    else if (e.key === 'Enter') { e.preventDefault(); reset(); }
  });
  ctx.panels.subscribe(() => show(current()));
  show(current());
  return { el, sync: () => show(current()) };
}
