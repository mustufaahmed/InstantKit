// @ts-check
/**
 * Registry queries used by the shell. Pure functions over (tools, categories) so the same
 * code can run against a simulated registry (scalability tests).
 */
import { TOOLS } from './tools.js';
import { CATEGORIES } from '../config/categories.js';

/**
 * @typedef {import('./types.js').ToolEntry} ToolEntry
 * @typedef {import('../config/categories.js').Category} Category
 *
 * @typedef {Object} Registry
 * @property {ToolEntry[]} tools                 Enabled tools, sorted by category then order.
 * @property {Category[]} categories             Categories that have at least one enabled tool.
 * @property {Map<string, ToolEntry>} byId
 * @property {Map<string, ToolEntry>} bySlug
 * @property {Map<string, Category>} categoryById
 * @property {Map<string, ToolEntry[]>} toolsByCategory
 */

/**
 * @param {ToolEntry[]} tools
 * @param {readonly Category[]} categories
 * @returns {Registry}
 */
export function createRegistry(tools, categories) {
  const catOrder = new Map(categories.map((c) => [c.id, c.order]));
  const enabled = tools
    .filter((t) => t.enabled && catOrder.has(t.category))
    .sort((a, b) => (catOrder.get(a.category) ?? 0) - (catOrder.get(b.category) ?? 0) || a.order - b.order || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  /** @type {Map<string, ToolEntry[]>} */
  const toolsByCategory = new Map();
  for (const t of enabled) {
    const list = toolsByCategory.get(t.category);
    if (list) list.push(t); else toolsByCategory.set(t.category, [t]);
  }
  const visibleCats = [...categories].filter((c) => toolsByCategory.has(c.id)).sort((a, b) => a.order - b.order);
  return {
    tools: enabled,
    categories: visibleCats,
    byId: new Map(enabled.map((t) => [t.id, t])),
    bySlug: new Map(enabled.map((t) => [t.slug, t])),
    categoryById: new Map(visibleCats.map((c) => [c.id, c])),
    toolsByCategory,
  };
}

/**
 * Related tools: same category first (nearest by order), then tools sharing keywords.
 * @param {Registry} reg
 * @param {ToolEntry} entry
 * @param {number} [limit]
 */
export function relatedTools(reg, entry, limit = 4) {
  const kw = new Set(entry.keywords);
  return reg.tools
    .filter((t) => t.id !== entry.id)
    .map((t) => {
      let score = t.category === entry.category ? 10 - Math.min(9, Math.abs(t.order - entry.order) / 10) : 0;
      for (const k of t.keywords) if (kw.has(k)) score += 3;
      return { t, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.t);
}

/** The production registry. */
export const registry = createRegistry(TOOLS, CATEGORIES);
