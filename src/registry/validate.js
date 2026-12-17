// @ts-check
/**
 * Registry validation. Pure function, used by unit tests, `npm run validate` and the
 * production build (which fails on any error). Module existence is checked separately
 * by scripts/validate-registry.mjs because it needs the file system.
 */

const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED_SLUGS = new Set(['index', 'tools', 'src', 'vendor', 'assets', 'sitemap', '404']);

/**
 * @param {import('./types.js').ToolEntry[]} tools
 * @param {readonly import('../config/categories.js').Category[]} categories
 * @param {Record<string, { layouts: string[] }>} templates
 * @param {Set<string>} iconNames
 * @returns {string[]} errors (empty when valid)
 */
export function validateRegistry(tools, categories, templates, iconNames) {
  const errors = [];
  const ids = new Set();
  const slugs = new Set();
  const catIds = new Set();

  for (const c of categories) {
    if (!ID_RE.test(c.id)) errors.push(`category "${c.id}": id must be kebab-case`);
    if (catIds.has(c.id)) errors.push(`category "${c.id}": duplicate id`);
    catIds.add(c.id);
    if (!iconNames.has(c.icon)) errors.push(`category "${c.id}": unknown icon "${c.icon}"`);
  }

  tools.forEach((t, i) => {
    const where = `tool #${i} "${t && t.id}"`;
    if (!t || typeof t !== 'object') { errors.push(`tool #${i}: not an object`); return; }
    for (const key of ['id', 'name', 'slug', 'description', 'category', 'icon', 'template', 'defaultLayout']) {
      // @ts-ignore dynamic key check
      if (typeof t[key] !== 'string' || !t[key].trim()) errors.push(`${where}: "${key}" must be a non-empty string`);
    }
    if (!ID_RE.test(t.id)) errors.push(`${where}: id must be kebab-case`);
    if (ids.has(t.id)) errors.push(`${where}: duplicate id`);
    ids.add(t.id);
    if (!ID_RE.test(t.slug)) errors.push(`${where}: slug must be kebab-case`);
    if (RESERVED_SLUGS.has(t.slug)) errors.push(`${where}: slug "${t.slug}" is reserved`);
    if (slugs.has(t.slug)) errors.push(`${where}: duplicate route "${t.slug}.html"`);
    slugs.add(t.slug);
    for (const legacy of t.legacyPaths || []) {
      if (slugs.has(legacy.replace(/\.html$/, ''))) errors.push(`${where}: legacy path "${legacy}" collides with a route`);
    }
    if (!catIds.has(t.category)) errors.push(`${where}: unknown category "${t.category}"`);
    if (!iconNames.has(t.icon)) errors.push(`${where}: unknown icon "${t.icon}"`);
    if (typeof t.description === 'string' && t.description.length > 120) errors.push(`${where}: description longer than 120 characters`);
    if (!Array.isArray(t.keywords) || t.keywords.some((k) => typeof k !== 'string')) errors.push(`${where}: keywords must be an array of strings`);
    if (!Array.isArray(t.aliases) || t.aliases.some((k) => typeof k !== 'string')) errors.push(`${where}: aliases must be an array of strings`);
    if (typeof t.load !== 'function') errors.push(`${where}: load must be a function returning import()`);
    if (typeof t.order !== 'number' || !Number.isFinite(t.order)) errors.push(`${where}: order must be a number`);
    if (typeof t.enabled !== 'boolean') errors.push(`${where}: enabled must be a boolean`);
    const tpl = templates[t.template];
    if (!tpl) {
      errors.push(`${where}: unknown template "${t.template}"`);
    } else {
      if (!Array.isArray(t.layouts) || !t.layouts.length) errors.push(`${where}: layouts must list at least one layout`);
      else {
        for (const l of t.layouts) if (!tpl.layouts.includes(l)) errors.push(`${where}: layout "${l}" is not supported by template "${t.template}"`);
        if (new Set(t.layouts).size !== t.layouts.length) errors.push(`${where}: duplicate layouts`);
        if (!t.layouts.includes(t.defaultLayout)) errors.push(`${where}: defaultLayout "${t.defaultLayout}" is not in layouts`);
      }
    }
  });
  return errors;
}
