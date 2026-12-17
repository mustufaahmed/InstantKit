// @ts-check
/** Mirrors the breakpoints documented in src/styles/tokens.css. */
export const BREAKPOINTS = { sm: 480, md: 768, lg: 1024, xl: 1280 };

/** Container widths (px) at which workspaces change arrangement, see src/templates/workspace.js. */
export const WORKSPACE = {
  /** Below this width a vertical toolbar no longer fits between two usable panels. */
  verticalMin: 860,
  /** Below this width panels are stacked one above the other. */
  stackedMax: 640,
};
