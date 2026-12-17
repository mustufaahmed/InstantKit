// @ts-check
/**
 * Template 4 — Calculator tools (VAT, percentage, salary, date, timestamp…).
 *   input form | result breakdown     (stacked on narrow screens)
 * Calculators update results immediately as inputs change; the tool owns the form content.
 */
import { h } from '../ui/dom.js';
import { createWorkspace } from './workspace.js';

/**
 * @param {import('../registry/types.js').ToolContext} ctx
 * @param {{ form: { title: string, id?: string, actions?: Node[], content: Node[] }, result: { title: string, id?: string, actions?: Node[], content: Node[] } }} o
 */
export function createCalculatorWorkspace(ctx, o) {
  const fid = o.form.id || 'form';
  const rid = o.result.id || 'result';
  const formBody = h('div', { class: 'panel-body', id: fid + 'Body' }, ...o.form.content);
  const resultBody = h('div', { class: 'panel-body', id: rid + 'Body', 'aria-live': 'polite' }, ...o.result.content);
  const form = h('section', { class: 'panel', id: fid + 'Panel', 'aria-labelledby': fid + 'Title' },
    h('div', { class: 'panel-head' }, h('h2', { id: fid + 'Title' }, o.form.title), o.form.actions ? h('div', { class: 'actions' }, ...o.form.actions) : null),
    formBody);
  const result = h('section', { class: 'panel', id: rid + 'Panel', 'aria-labelledby': rid + 'Title' },
    h('div', { class: 'panel-head' }, h('h2', { id: rid + 'Title' }, o.result.title), o.result.actions ? h('div', { class: 'actions' }, ...o.result.actions) : null),
    resultBody);
  const ws = createWorkspace(ctx, { template: 'calculator', a: form, b: result, resizable: false });
  return { ws, form, formBody, result, resultBody };
}
