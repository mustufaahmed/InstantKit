// @ts-check
/**
 * Template 3 — Generator tools (UUID, hash, cron, password, QR…).
 *   settings panel | result panel      (resizable; stacked on narrow screens)
 * The tool fills the settings body and the result body; the template provides the frame.
 */
import { h } from '../ui/dom.js';
import { createWorkspace } from './workspace.js';

/**
 * @param {import('../registry/types.js').ToolContext} ctx
 * @param {{ settings: { title: string, id?: string, actions?: Node[], content: Node[] }, result: { title: string, id?: string, actions?: Node[], content: Node[], flush?: boolean } }} o
 */
export function createGeneratorWorkspace(ctx, o) {
  const sid = o.settings.id || 'settings';
  const rid = o.result.id || 'result';
  const settingsBody = h('div', { class: 'panel-body', id: sid + 'Body' }, ...o.settings.content);
  const resultMeta = h('span', { class: 'meta', id: rid + 'Meta' });
  const resultBody = h('div', { class: 'panel-body' + (o.result.flush ? ' flush' : ''), id: rid + 'Body', style: o.result.flush ? { display: 'flex', flexDirection: 'column' } : null }, ...o.result.content);
  const settings = h('section', { class: 'panel', id: sid + 'Panel', 'aria-labelledby': sid + 'Title' },
    h('div', { class: 'panel-head' }, h('h2', { id: sid + 'Title' }, o.settings.title), o.settings.actions ? h('div', { class: 'actions' }, ...o.settings.actions) : null),
    settingsBody);
  const result = h('section', { class: 'panel', id: rid + 'Panel', 'aria-labelledby': rid + 'Title' },
    h('div', { class: 'panel-head' }, h('h2', { id: rid + 'Title' }, o.result.title), resultMeta, o.result.actions ? h('div', { class: 'actions' }, ...o.result.actions) : null),
    resultBody);
  const ws = createWorkspace(ctx, { template: 'generator', a: settings, b: result });
  return { ws, settings, settingsBody, result, resultBody, resultMeta };
}
