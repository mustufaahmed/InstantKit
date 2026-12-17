// @ts-check
/** Site-wide settings. Branding lives here only. */
export const SITE = {
  name: 'Developer Tools',
  shortName: 'DevTools',
  tagline: 'Fast, private utilities that run entirely in your browser.',
  /** Shown wherever the privacy model is summarised. Must stay true: see decisions.md. */
  privacy: 'Everything runs locally in your browser. Nothing you enter or open is uploaded.',
  /** Absolute site URL for the sitemap (set SITE_URL when building; empty = no sitemap). */
  url: /** @type {any} */ (globalThis).process?.env?.SITE_URL || '',
};
