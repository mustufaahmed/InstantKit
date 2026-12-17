// @ts-check
/**
 * Type definitions for the tool registry and tool modules (JSDoc, checked by `npm run typecheck`).
 * This file has no runtime code.
 *
 * @typedef {'io' | 'compare' | 'generator' | 'calculator' | 'file' | 'visual'} TemplateId
 * @typedef {'vertical' | 'horizontal' | 'default'} LayoutId
 *
 * @typedef {Object} ToolCapabilities
 * @property {boolean} [upload]      Accepts local files (never uploaded anywhere).
 * @property {boolean} [download]    Can save results locally.
 * @property {boolean} [copy]        Can copy results to the clipboard.
 * @property {boolean} [worker]      Uses a Web Worker for heavy processing.
 * @property {boolean} [shortcut]    Ctrl/Cmd+Enter runs the primary action.
 *
 * @typedef {Object} ToolEntry
 * @property {string} id              Unique, immutable identifier (kebab-case). Used for preferences.
 * @property {string} name            Display name.
 * @property {string} slug            URL segment: the tool lives at <slug>.html.
 * @property {string} description     One short sentence (cards, search, meta description).
 * @property {string} category        Primary category id (src/config/categories.js).
 * @property {string} icon            Icon name (src/ui/icons.generated.js).
 * @property {string[]} keywords      Discovery tags.
 * @property {string[]} aliases       Alternative names people search for.
 * @property {() => Promise<{ default: ToolModule }>} load   Lazy module import (never eager).
 * @property {TemplateId} template    Workspace template.
 * @property {LayoutId[]} layouts     Supported layouts (subset of the template's layouts).
 * @property {LayoutId} defaultLayout Layout used when the user has no preference.
 * @property {ToolCapabilities} [capabilities]
 * @property {string[]} [legacyPaths] Old URLs that must keep working (served as aliases).
 * @property {number} order           Sort order inside its category.
 * @property {boolean} enabled        Only enabled (finished) tools are shown or routable.
 *
 * @typedef {Object} ToolContext
 * @property {ToolEntry} entry
 * @property {HTMLElement} root       Element the tool renders into (cleared on unmount).
 * @property {AbortSignal} signal     Aborted on unmount: pass it to addEventListener.
 * @property {(fn: () => void) => void} onCleanup   Run fn on unmount (workers, timers, object URLs).
 * @property {(kind: '' | 'ok' | 'error' | 'busy', message: string) => void} status
 * @property {(handler: (e: KeyboardEvent) => void) => void} onPrimaryShortcut  Ctrl/Cmd+Enter.
 * @property {(cb: (layout: string) => void) => void} onLayoutChange
 * @property {() => string} layout    Current effective layout.
 * @property {ToolPanels} panels    Persisted panel sizes (used by the workspace templates).
 *
 * @typedef {Object} ToolPanels
 * @property {(key: string) => (number | undefined)} get
 * @property {(key: string, ratio: number) => void} set
 * @property {(key: string) => void} reset
 * @property {(cb: () => void) => void} subscribe
 *
 * @typedef {Object} ToolInstance
 * @property {() => void} [unmount]
 *
 * @typedef {Object} ToolModule
 * @property {(ctx: ToolContext) => (ToolInstance | void)} mount
 * @property {(URL | string)[]} [styles]  Tool stylesheets, scoped to [data-tool="<id>"]; loaded before mount.
 */
export {};
