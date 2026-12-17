// @ts-check
/**
 * Local tool search over name, description, category, keywords and aliases.
 * The index is built once from the registry; a query is a linear scan over precomputed,
 * normalised strings (well under 1 ms for 1,000 tools). Every query word must match
 * something; matches in the name weigh most, then aliases/keywords, category, description.
 */

/**
 * Lowercase, strip accents (é -> e) and Arabic diacritics, unify Arabic letter variants,
 * collapse separators. Used for both the index and the query.
 * @param {string} s
 */
export function normalize(s) {
  return String(s)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // Latin combining marks
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '') // Arabic harakat, dagger alef, tatweel
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627') // alef variants -> alef
    .replace(/\u0649/g, '\u064a') // alef maqsura -> ya
    .replace(/\u0629/g, '\u0647') // ta marbuta -> ha
    .replace(/[\s_/.,:;()\-–—+]+/g, ' ')
    .trim();
}

/**
 * @typedef {import('../registry/types.js').ToolEntry} ToolEntry
 * @typedef {{ entry: ToolEntry, name: string, nameWords: string[], tags: string[], category: string, description: string }} IndexItem
 */

/**
 * @param {ToolEntry[]} tools
 * @param {Map<string, { name: string }>} categoryById
 */
export function createSearchIndex(tools, categoryById) {
  /** @type {IndexItem[]} */
  const items = tools.map((entry) => {
    const name = normalize(entry.name);
    const cat = categoryById.get(entry.category);
    return {
      entry,
      name,
      nameWords: name.split(' '),
      tags: [...entry.aliases, ...entry.keywords].map(normalize),
      category: cat ? normalize(cat.name) + ' ' + entry.category : entry.category,
      description: normalize(entry.description),
    };
  });

  /**
   * @param {string} query
   * @param {{ category?: string, limit?: number }} [opts]
   * @returns {ToolEntry[]}
   */
  function search(query, opts = {}) {
    const q = normalize(query);
    const pool = opts.category ? items.filter((it) => it.entry.category === opts.category) : items;
    if (!q) return pool.map((it) => it.entry).slice(0, opts.limit ?? pool.length);
    const words = q.split(' ');
    /** @type {{ entry: ToolEntry, score: number, name: string }[]} */
    const hits = [];
    for (const it of pool) {
      let total = 0;
      let ok = true;
      for (const w of words) {
        const s = scoreWord(it, w);
        if (!s) { ok = false; break; }
        total += s;
      }
      if (!ok) continue;
      if (it.name === q) total += 100;
      else if (it.name.startsWith(q)) total += 40;
      hits.push({ entry: it.entry, score: total, name: it.name });
    }
    // Ties sort by the normalised name with a plain comparison: localeCompare would
    // initialise the ICU collator on first use (15–25 ms on the first keystroke).
    hits.sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return hits.slice(0, opts.limit ?? hits.length).map((h) => h.entry);
  }

  return { search, size: items.length };
}

/** @param {IndexItem} it @param {string} w */
function scoreWord(it, w) {
  let best = 0;
  for (const nw of it.nameWords) {
    if (nw === w) best = Math.max(best, 30);
    else if (nw.startsWith(w)) best = Math.max(best, 24);
  }
  if (best < 12 && it.name.includes(w)) best = Math.max(best, 12);
  if (best < 20) {
    for (const t of it.tags) {
      if (t === w) { best = Math.max(best, 20); break; }
      if (t.startsWith(w) || t.includes(' ' + w)) best = Math.max(best, 14);
      else if (w.length > 2 && t.includes(w)) best = Math.max(best, 8);
    }
  }
  if (best < 8 && (it.category.startsWith(w) || it.category.includes(' ' + w))) best = Math.max(best, 8);
  if (best < 4 && w.length > 1 && it.description.includes(w)) best = Math.max(best, 4);
  return best;
}
