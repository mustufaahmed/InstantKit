// @ts-check
/**
 * Workspace templates and the layouts each supports. A tool may support a subset.
 * @type {Readonly<Record<import('./types.js').TemplateId, { name: string, layouts: import('./types.js').LayoutId[], description: string }>>}
 */
export const TEMPLATES = Object.freeze({
  io: { name: 'Input / output', layouts: ['vertical', 'horizontal'], description: 'Input editor, action toolbar, output editor.' },
  compare: { name: 'Comparison', layouts: ['horizontal'], description: 'Original and modified inputs with a highlighted comparison.' },
  generator: { name: 'Generator', layouts: ['default'], description: 'Settings panel and generated result.' },
  calculator: { name: 'Calculator', layouts: ['default'], description: 'Structured inputs and an immediate result breakdown.' },
  file: { name: 'File processing', layouts: ['default'], description: 'Local file selection, options, progress and local download.' },
  visual: { name: 'Visual', layouts: ['default'], description: 'Settings panel and visual preview.' },
});

/** Human labels for layouts (layout selector). */
export const LAYOUT_LABELS = Object.freeze({
  vertical: 'Vertical toolbar',
  horizontal: 'Horizontal toolbar',
  default: 'Default',
});
