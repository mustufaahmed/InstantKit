// @ts-check
/**
 * Template 6 — Visual and image tools (compressor, resizer, cropper, colour picker, SVG).
 *   settings | preview stage (original and processed side by side when relevant)
 */
import { h } from '../ui/dom.js';
import { createWorkspace } from './workspace.js';

/**
 * @param {import('../registry/types.js').ToolContext} ctx
 * @param {{ settings: { title: string, content: Node[] }, preview: { title: string, actions?: Node[], frames: { id: string, caption: string }[] } }} o
 */
export function createVisualWorkspace(ctx, o) {
  const settingsBody = h('div', { class: 'panel-body', id: 'settingsBody', style: { display: 'flex', flexDirection: 'column', gap: '16px' } }, ...o.settings.content);
  const settings = h('section', { class: 'panel', id: 'settingsPanel', 'aria-labelledby': 'settingsTitle' },
    h('div', { class: 'panel-head' }, h('h2', { id: 'settingsTitle' }, o.settings.title)), settingsBody);
  /** @type {Record<string, { figure: HTMLElement, caption: HTMLElement }>} */
  const frames = {};
  const stage = h('div', { class: 'preview-stage', id: 'previewStage' }, o.preview.frames.map((f) => {
    const figure = h('figure', { id: f.id, 'aria-label': f.caption });
    const caption = h('figcaption', { id: f.id + 'Caption' }, f.caption);
    frames[f.id] = { figure, caption };
    return h('div', { class: 'preview-frame' }, figure, caption);
  }));
  const preview = h('section', { class: 'panel', id: 'previewPanel', 'aria-labelledby': 'previewTitle' },
    h('div', { class: 'panel-head' }, h('h2', { id: 'previewTitle' }, o.preview.title), o.preview.actions ? h('div', { class: 'actions' }, ...o.preview.actions) : null),
    h('div', { class: 'panel-body' }, stage));
  const ws = createWorkspace(ctx, { template: 'visual', a: settings, b: preview });
  return { ws, settingsBody, frames, stage };
}
