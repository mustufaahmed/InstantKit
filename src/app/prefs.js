// @ts-check
/**
 * Central preference store. Lightweight UI preferences only: tool inputs, outputs, tokens,
 * passwords, source code and files are NEVER stored.
 *
 * Stored as one JSON object in localStorage. Unavailable storage (privacy modes, quota)
 * and corrupted values are handled: every field is validated and falls back to defaults.
 * The same key and shape are read by the inline boot script (see scripts/routes.mjs) so
 * theme, sidebar and editor size apply before the first paint.
 */

export const PREFS_KEY = 'devtools:prefs:v1';
const LEGACY_THEME_KEY = 'jf-theme'; // used by the original JSON Formatter page
export const MAX_RECENT = 8;
export const MAX_FAVORITES = 200;

/**
 * @typedef {'light' | 'dark' | 'system'} ThemePref
 * @typedef {'vertical' | 'horizontal'} ToolbarPref
 * @typedef {Object} Prefs
 * @property {ThemePref} theme
 * @property {ToolbarPref} toolbar                    Global preferred toolbar orientation.
 * @property {Record<string, string>} toolLayouts     Per-tool layout overrides (tool id -> layout).
 * @property {{ collapsed: boolean, open: Record<string, boolean> }} sidebar
 * @property {{ fontSize: number, wrap: boolean, lineNumbers: boolean }} editor
 * @property {Record<string, number>} panels          Panel split ratios (key -> 0..1).
 * @property {string[]} favorites                     Tool ids.
 * @property {string[]} recent                        Tool ids, most recent first.
 */

export const FONT_SIZES = [12, 13, 14, 16];

/** @returns {Prefs} */
export function defaults() {
  return {
    theme: 'system',
    toolbar: 'vertical',
    toolLayouts: {},
    sidebar: { collapsed: false, open: {} },
    editor: { fontSize: 13, wrap: true, lineNumbers: true },
    panels: {},
    favorites: [],
    recent: [],
  };
}

const ID_RE = /^[a-z0-9-]{1,64}$/;
const KEY_RE = /^[a-z0-9:_-]{1,96}$/;

/**
 * Validate an untrusted value into a well-formed Prefs object.
 * @param {any} raw
 * @returns {Prefs}
 */
export function sanitize(raw) {
  const d = defaults();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return d;
  const p = d;
  if (['light', 'dark', 'system'].includes(raw.theme)) p.theme = raw.theme;
  if (['vertical', 'horizontal'].includes(raw.toolbar)) p.toolbar = raw.toolbar;
  if (raw.toolLayouts && typeof raw.toolLayouts === 'object') {
    for (const [k, v] of Object.entries(raw.toolLayouts)) {
      if (ID_RE.test(k) && typeof v === 'string' && /^[a-z]{1,20}$/.test(v)) p.toolLayouts[k] = v;
    }
  }
  if (raw.sidebar && typeof raw.sidebar === 'object') {
    p.sidebar.collapsed = raw.sidebar.collapsed === true;
    if (raw.sidebar.open && typeof raw.sidebar.open === 'object') {
      for (const [k, v] of Object.entries(raw.sidebar.open)) if (ID_RE.test(k) && typeof v === 'boolean') p.sidebar.open[k] = v;
    }
  }
  if (raw.editor && typeof raw.editor === 'object') {
    if (FONT_SIZES.includes(raw.editor.fontSize)) p.editor.fontSize = raw.editor.fontSize;
    if (typeof raw.editor.wrap === 'boolean') p.editor.wrap = raw.editor.wrap;
    if (typeof raw.editor.lineNumbers === 'boolean') p.editor.lineNumbers = raw.editor.lineNumbers;
  }
  if (raw.panels && typeof raw.panels === 'object') {
    for (const [k, v] of Object.entries(raw.panels)) if (KEY_RE.test(k) && typeof v === 'number' && v > 0.05 && v < 0.95) p.panels[k] = v;
  }
  const ids = (/** @type {any} */ a, /** @type {number} */ max) => (Array.isArray(a) ? [...new Set(a.filter((x) => typeof x === 'string' && ID_RE.test(x)))].slice(0, max) : []);
  p.favorites = ids(raw.favorites, MAX_FAVORITES);
  p.recent = ids(raw.recent, MAX_RECENT);
  return p;
}

/**
 * Create a store bound to a Storage-like object (window.localStorage in the app, a fake in tests).
 * @param {{ getItem(k: string): string | null, setItem(k: string, v: string): void, removeItem(k: string): void } | null} storage
 */
export function createPrefs(storage) {
  /** @type {Prefs} */
  let state;
  let persistent = !!storage;
  try {
    const text = storage ? storage.getItem(PREFS_KEY) : null;
    let raw = null;
    try { raw = text ? JSON.parse(text) : null; } catch (e) { raw = null; }
    state = sanitize(raw);
    if (!text && storage) {
      const legacy = storage.getItem(LEGACY_THEME_KEY);
      if (legacy === 'dark' || legacy === 'light') state.theme = legacy;
    }
  } catch (e) {
    persistent = false; // storage throws (e.g. disabled cookies): keep preferences for this visit only
    state = defaults();
  }

  const events = new EventTarget();

  function save() {
    if (!persistent || !storage) return;
    try { storage.setItem(PREFS_KEY, JSON.stringify(state)); } catch (e) { persistent = false; }
  }

  /** @param {string} key */
  function emit(key) {
    events.dispatchEvent(new CustomEvent('change', { detail: { key } }));
  }

  return {
    /** Current preferences (treat as read-only; use update()). */
    get value() { return state; },
    get persistent() { return persistent; },
    /**
     * Mutate preferences and persist.
     * @param {string} key   Which area changed (for listeners), e.g. 'theme', 'favorites'.
     * @param {(p: Prefs) => void} fn
     */
    update(key, fn) {
      const next = structuredClone(state);
      fn(next);
      state = sanitize(next);
      save();
      emit(key);
    },
    /** @param {(key: string) => void} cb @param {AbortSignal} [signal] */
    subscribe(cb, signal) {
      events.addEventListener('change', (e) => cb(/** @type {CustomEvent} */ (e).detail.key), { signal });
    },
    /** Reset one area to its default. @param {keyof Prefs} key */
    reset(key) {
      const d = defaults();
      this.update(key, (p) => { /** @type {any} */ (p)[key] = d[key]; });
    },
    resetAll() {
      state = defaults();
      save();
      emit('*');
    },
    /** @param {string} id */
    isFavorite(id) { return state.favorites.includes(id); },
    /** @param {string} id */
    toggleFavorite(id) {
      this.update('favorites', (p) => {
        p.favorites = p.favorites.includes(id) ? p.favorites.filter((x) => x !== id) : [id, ...p.favorites];
      });
      return state.favorites.includes(id);
    },
    /** @param {string} id */
    touchRecent(id) {
      if (state.recent[0] === id) return;
      this.update('recent', (p) => { p.recent = [id, ...p.recent.filter((x) => x !== id)].slice(0, MAX_RECENT); });
    },
  };
}

/** @typedef {ReturnType<typeof createPrefs>} PrefStore */

/** Resolve the theme preference to the theme actually shown. @param {ThemePref} pref */
export function resolveTheme(pref) {
  if (pref === 'light' || pref === 'dark') return pref;
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Apply the document-level preferences (theme, sidebar, editor) to <html>. @param {Prefs} p */
export function applyDocumentPrefs(p) {
  const root = document.documentElement;
  root.dataset.theme = resolveTheme(p.theme);
  root.dataset.themePref = p.theme;
  root.dataset.sidebar = p.sidebar.collapsed ? 'collapsed' : 'expanded';
  root.dataset.codeSize = String(p.editor.fontSize);
  root.dataset.wrap = p.editor.wrap ? 'on' : 'off';
  root.dataset.lines = p.editor.lineNumbers ? 'on' : 'off';
}

/** Storage that may be unavailable (throws on access in some privacy modes). */
export function safeLocalStorage() {
  try {
    const s = window.localStorage;
    const probe = '__devtools_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch (e) {
    return null;
  }
}
