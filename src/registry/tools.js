// @ts-check
/**
 * THE tool registry: the single source of truth for navigation, the directory, search,
 * routes, breadcrumbs, favorites, recents, related tools and the sitemap.
 * Entries contain metadata and a lazy `load` reference only: no tool code is imported here.
 *
 * To add a tool: create src/tools/<id>/ and add one entry below (see TOOL_DEVELOPMENT_GUIDE.md).
 * The registry is validated by tests and by the production build (src/registry/validate.js).
 */

/** @type {import('./types.js').ToolEntry[]} */
export const TOOLS = [
  // ---------------- Developer Tools ----------------
  {
    id: 'json-formatter', name: 'JSON Formatter', slug: 'json-formatter', category: 'developer', icon: 'braces', order: 10,
    description: 'Validate, beautify and minify JSON; convert it to CSV, XML or YAML.',
    keywords: ['json', 'beautify', 'prettify', 'validate', 'validator', 'minify', 'lint', 'csv', 'xml', 'yaml', 'convert'],
    aliases: ['json beautifier', 'json validator', 'json viewer', 'json pretty print', 'json lint'],
    template: 'io', layouts: ['vertical', 'horizontal'], defaultLayout: 'vertical',
    capabilities: { upload: true, download: true, copy: true, shortcut: true },
    legacyPaths: [], enabled: true,
    load: () => import('../tools/json-formatter/tool.js'),
  },
  {
    id: 'sql-formatter', name: 'SQL Formatter', slug: 'sql-formatter', category: 'developer', icon: 'database', order: 20,
    description: 'Format and beautify SQL for many dialects with configurable indentation.',
    keywords: ['sql', 'query', 'format', 'beautify', 'mysql', 'postgresql', 'tsql', 'oracle', 'sqlite'],
    aliases: ['sql beautifier', 'sql pretty print', 'query formatter'],
    template: 'io', layouts: ['vertical', 'horizontal'], defaultLayout: 'vertical',
    capabilities: { upload: true, download: true, copy: true, worker: true, shortcut: true }, enabled: true,
    load: () => import('../tools/sql-formatter/tool.js'),
  },
  {
    id: 'html-formatter', name: 'HTML Formatter', slug: 'html-formatter', category: 'developer', icon: 'file-code', order: 30,
    description: 'Beautify or minify HTML, including embedded CSS and scripts.',
    keywords: ['html', 'markup', 'format', 'beautify', 'minify', 'pretty'],
    aliases: ['html beautifier', 'html minifier', 'html prettifier'],
    template: 'io', layouts: ['vertical', 'horizontal'], defaultLayout: 'vertical',
    capabilities: { upload: true, download: true, copy: true, worker: true, shortcut: true }, enabled: true,
    load: () => import('../tools/html-formatter/tool.js'),
  },
  {
    id: 'css-formatter', name: 'CSS Formatter', slug: 'css-formatter', category: 'developer', icon: 'palette', order: 40,
    description: 'Beautify or minify CSS stylesheets.',
    keywords: ['css', 'stylesheet', 'format', 'beautify', 'minify'],
    aliases: ['css beautifier', 'css minifier'],
    template: 'io', layouts: ['vertical', 'horizontal'], defaultLayout: 'vertical',
    capabilities: { upload: true, download: true, copy: true, worker: true, shortcut: true }, enabled: true,
    load: () => import('../tools/css-formatter/tool.js'),
  },
  {
    id: 'js-formatter', name: 'JavaScript Formatter', slug: 'js-formatter', category: 'developer', icon: 'square-code', order: 50,
    description: 'Beautify or minify JavaScript without running it.',
    keywords: ['javascript', 'js', 'ecmascript', 'format', 'beautify', 'minify', 'uglify', 'terser'],
    aliases: ['js beautifier', 'javascript minifier', 'js minifier'],
    template: 'io', layouts: ['vertical', 'horizontal'], defaultLayout: 'vertical',
    capabilities: { upload: true, download: true, copy: true, worker: true, shortcut: true }, enabled: true,
    load: () => import('../tools/js-formatter/tool.js'),
  },
  {
    id: 'yaml-formatter', name: 'YAML Formatter & Validator', slug: 'yaml-formatter', category: 'developer', icon: 'list-tree', order: 60,
    description: 'Format YAML (comments kept), find syntax errors and convert to JSON.',
    keywords: ['yaml', 'yml', 'format', 'validate', 'lint', 'json', 'kubernetes', 'docker compose'],
    aliases: ['yaml validator', 'yaml linter', 'yaml to json'],
    template: 'io', layouts: ['vertical', 'horizontal'], defaultLayout: 'vertical',
    capabilities: { upload: true, download: true, copy: true, worker: true, shortcut: true }, enabled: true,
    load: () => import('../tools/yaml-formatter/tool.js'),
  },
  {
    id: 'regex-tester', name: 'Regex Tester', slug: 'regex-tester', category: 'developer', icon: 'regex', order: 70,
    description: 'Test patterns with flags, live match highlighting and capture groups.',
    keywords: ['regex', 'regexp', 'regular expression', 'pattern', 'match', 'replace', 'capture group'],
    aliases: ['regular expression tester', 'regexp tester', 'regex debugger'],
    template: 'io', layouts: ['vertical', 'horizontal'], defaultLayout: 'vertical',
    capabilities: { download: true, copy: true, worker: true }, enabled: true,
    load: () => import('../tools/regex-tester/tool.js'),
  },
  {
    id: 'diff-checker', name: 'Code Difference Checker', slug: 'diff-checker', category: 'developer', icon: 'diff', order: 80,
    description: 'Side-by-side comparison with additions, deletions and modifications.',
    keywords: ['diff', 'compare', 'difference', 'changes', 'patch', 'text compare', 'code compare'],
    aliases: ['text diff', 'code diff', 'compare text', 'diff checker'],
    template: 'compare', layouts: ['horizontal'], defaultLayout: 'horizontal',
    capabilities: { upload: true, download: true, copy: true, worker: true, shortcut: true }, enabled: true,
    load: () => import('../tools/diff-checker/tool.js'),
  },

  // ---------------- Encoders & Converters ----------------
  {
    id: 'base64', name: 'Base64 Encoder / Decoder', slug: 'base64', category: 'encoders', icon: 'binary', order: 10,
    description: 'Encode and decode Unicode text as Base64 or Base64URL.',
    keywords: ['base64', 'base64url', 'encode', 'decode', 'utf-8'],
    aliases: ['base64 encode', 'base64 decode', 'b64'],
    template: 'io', layouts: ['vertical', 'horizontal'], defaultLayout: 'vertical',
    capabilities: { upload: true, download: true, copy: true, shortcut: true }, enabled: true,
    load: () => import('../tools/base64/tool.js'),
  },
  {
    id: 'url-encoder', name: 'URL Encoder / Decoder', slug: 'url-encoder', category: 'encoders', icon: 'link', order: 20,
    description: 'Percent-encode and decode URL components or full URLs, and inspect URL parts.',
    keywords: ['url', 'uri', 'percent encoding', 'encode', 'decode', 'query string', 'urlencode'],
    aliases: ['url encode', 'url decode', 'urlencoder', 'percent encoder'],
    template: 'io', layouts: ['vertical', 'horizontal'], defaultLayout: 'vertical',
    capabilities: { upload: true, download: true, copy: true, shortcut: true }, enabled: true,
    load: () => import('../tools/url-encoder/tool.js'),
  },
  {
    id: 'jwt-decoder', name: 'JWT Decoder', slug: 'jwt-decoder', category: 'encoders', icon: 'key-round', order: 30,
    description: 'Decode JWT header, payload and expiry. Signatures are not verified.',
    keywords: ['jwt', 'json web token', 'token', 'decode', 'claims', 'bearer', 'oauth', 'jose'],
    aliases: ['jwt parser', 'jwt viewer', 'token decoder'],
    template: 'io', layouts: ['vertical', 'horizontal'], defaultLayout: 'vertical',
    capabilities: { copy: true }, enabled: true,
    load: () => import('../tools/jwt-decoder/tool.js'),
  },
  {
    id: 'timestamp-converter', name: 'Unix Timestamp Converter', slug: 'timestamp-converter', category: 'encoders', icon: 'clock', order: 40,
    description: 'Convert Unix timestamps (s / ms) to dates and back, in any time zone.',
    keywords: ['unix', 'timestamp', 'epoch', 'date', 'time', 'time zone', 'utc', 'iso 8601', 'milliseconds'],
    aliases: ['epoch converter', 'unix time', 'date to timestamp'],
    template: 'calculator', layouts: ['default'], defaultLayout: 'default',
    capabilities: { copy: true }, enabled: true,
    load: () => import('../tools/timestamp-converter/tool.js'),
  },

  // ---------------- Generators ----------------
  {
    id: 'uuid-generator', name: 'UUID Generator', slug: 'uuid-generator', category: 'generators', icon: 'fingerprint', order: 10,
    description: 'Generate one or many random UUIDs (v4) or time-ordered UUIDs (v7).',
    keywords: ['uuid', 'guid', 'unique id', 'v4', 'v7', 'random', 'identifier'],
    aliases: ['guid generator', 'uuid v4', 'uuid v7'],
    template: 'generator', layouts: ['default'], defaultLayout: 'default',
    capabilities: { download: true, copy: true }, enabled: true,
    load: () => import('../tools/uuid-generator/tool.js'),
  },
  {
    id: 'hash-generator', name: 'Hash Generator', slug: 'hash-generator', category: 'generators', icon: 'hash', order: 20,
    description: 'MD5 and SHA-256 hashes of text or files.',
    keywords: ['hash', 'md5', 'sha256', 'sha-256', 'checksum', 'digest', 'file hash'],
    aliases: ['md5 generator', 'sha256 generator', 'checksum calculator'],
    template: 'generator', layouts: ['default'], defaultLayout: 'default',
    capabilities: { upload: true, copy: true, worker: true }, enabled: true,
    load: () => import('../tools/hash-generator/tool.js'),
  },
  {
    id: 'cron-generator', name: 'Cron Expression Generator', slug: 'cron-generator', category: 'generators', icon: 'calendar-clock', order: 30,
    description: 'Build cron expressions, read them in plain English and see upcoming runs.',
    keywords: ['cron', 'crontab', 'schedule', 'job', 'expression', 'next run'],
    aliases: ['crontab generator', 'cron builder', 'cron parser'],
    template: 'generator', layouts: ['default'], defaultLayout: 'default',
    capabilities: { copy: true }, enabled: true,
    load: () => import('../tools/cron-generator/tool.js'),
  },
];

/** Old URLs that now map to another route (served by the router and as static files). */
export const ROUTE_ALIASES = Object.freeze({
  'tools.html': 'index.html',
});
