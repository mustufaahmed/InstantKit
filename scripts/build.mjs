/**
 * Production build:  npm run build   (SITE_URL=https://example.com npm run build  adds a sitemap)
 *
 *  1. Validates the registry (fails the build on any error).
 *  2. Bundles workers and tool stylesheets referenced as `new URL('./x', import.meta.url)`.
 *  3. Bundles the app with code splitting: the shell is the only initial JavaScript; every
 *     tool, library and worker is a separate lazily loaded, content-hashed file.
 *  4. Writes one HTML page per route (from the registry) with modulepreload hints.
 *  5. Writes host config (.htaccess for Apache, _headers for Netlify/Cloudflare Pages),
 *     robots.txt and (with SITE_URL) sitemap.xml; copies third-party licences.
 *  6. Precompresses text assets (.br, .gz) and writes a size report; fails if the initial
 *     JavaScript exceeds the budget.
 * Output: dist/ (a static site; deploy the folder as-is).
 */
import * as esbuild from 'esbuild';
import { readFileSync, writeFileSync, rmSync, mkdirSync, readdirSync, cpSync, existsSync } from 'node:fs';
import { join, dirname, relative, resolve, basename, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync, brotliCompressSync, constants as zc } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const assetsDir = join(dist, 'assets');
const BUDGET_INITIAL_JS_GZIP = 100 * 1024;
const TARGET = ['es2022', 'chrome105', 'firefox110', 'safari16'];
const t0 = performance.now();

const { validateAll } = await import(pathToFileURL(join(root, 'scripts/validate-registry.mjs')).href);
const { writeRoutes, CSP } = await import(pathToFileURL(join(root, 'scripts/routes.mjs')).href);

/* ---------- 1. registry ---------- */
const v = await validateAll();
for (const w of v.warnings) console.warn('warning: ' + w);
if (v.errors.length) {
  for (const e of v.errors) console.error('error: ' + e);
  console.error('build failed: the registry is invalid');
  process.exit(1);
}

const { TOOLS } = await import(pathToFileURL(join(root, 'src/registry/tools.js')).href);
const enabledIds = new Set(TOOLS.filter((t) => t.enabled).map((t) => t.id));

rmSync(dist, { recursive: true, force: true });
mkdirSync(assetsDir, { recursive: true });

/* ---------- 2. URL-referenced assets (workers, tool styles) ---------- */
const URL_RE = /new URL\(\s*(['"])(\.\.?\/[^'"]+)\1\s*,\s*import\.meta\.url\s*\)/g;

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.js') && !e.name.endsWith('.test.js')) out.push(p);
  }
  return out;
}

/** Absolute path of each referenced asset -> entry name. */
const refs = new Map();
const scanFiles = walk(join(root, 'src')).filter((f) => {
  const m = /[\\/]src[\\/]tools[\\/]([^\\/]+)[\\/]/.exec(f);
  return !m || m[1].startsWith('_') || enabledIds.has(m[1]);
});
for (const file of scanFiles) {
  const src = readFileSync(file, 'utf8');
  for (const m of src.matchAll(URL_RE)) {
    const line = src.slice(src.lastIndexOf('\n', m.index) + 1, m.index);
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue; // documentation example in a comment
    const target = resolve(dirname(file), m[2]);
    if (!existsSync(target)) { console.error(`error: ${relative(root, file)} references missing ${m[2]}`); process.exit(1); }
    const folder = basename(dirname(target));
    refs.set(target, folder + '-' + basename(target, extname(target)));
  }
}

/** Absolute source path -> output file name in assets/. */
const assetMap = new Map();
const workerEntries = [...refs].filter(([p]) => p.endsWith('.js'));
const cssEntries = [...refs].filter(([p]) => p.endsWith('.css'));

if (workerEntries.length) {
  const r = await esbuild.build({
    entryPoints: workerEntries.map(([p, name]) => ({ in: p, out: name })),
    bundle: true, splitting: true, format: 'esm', minify: true, target: TARGET, outdir: assetsDir,
    entryNames: '[name]-[hash]', chunkNames: 'w-[name]-[hash]', metafile: true, legalComments: 'none', logLevel: 'warning',
    plugins: [urlAssetPlugin()],
  });
  mapOutputs(r.metafile);
}
if (cssEntries.length) {
  const r = await esbuild.build({
    entryPoints: cssEntries.map(([p, name]) => ({ in: p, out: name })),
    bundle: true, minify: true, outdir: assetsDir, entryNames: '[name]-[hash]', metafile: true, logLevel: 'warning',
  });
  mapOutputs(r.metafile);
}

function mapOutputs(meta) {
  for (const [out, info] of Object.entries(meta.outputs)) {
    if (info.entryPoint) assetMap.set(resolve(root, info.entryPoint), basename(out));
  }
}

/** Rewrites `new URL('./x', import.meta.url)` to the hashed output (all assets share one folder). */
function urlAssetPlugin() {
  return {
    name: 'url-assets',
    setup(build) {
      build.onLoad({ filter: /[\\/]src[\\/].*\.js$/ }, (args) => {
        let src = readFileSync(args.path, 'utf8');
        // Disabled (unfinished) tools are never bundled: their loader is replaced.
        if (/[\\/]src[\\/]registry[\\/]tools\.js$/.test(args.path)) {
          src = src.replace(/import\((['"])\.\.\/tools\/([a-z0-9-]+)\/tool\.js\1\)/g, (all, q, id) => (enabledIds.has(id) ? all : "Promise.reject(new Error('This tool is not available'))"));
          return { contents: src, loader: 'js' };
        }
        if (!src.includes('import.meta.url')) return undefined;
        const contents = src.replace(URL_RE, (all, q, rel) => {
          const out = assetMap.get(resolve(dirname(args.path), rel));
          return out ? `new URL('./${out}', import.meta.url)` : all;
        });
        return { contents, loader: 'js' };
      });
    },
  };
}

/* ---------- 3. app ---------- */
const app = await esbuild.build({
  // Tools are explicit entries so their lazy chunks are named tool-<id>-<hash>.js.
  entryPoints: [{ in: join(root, 'src/app/main.js'), out: 'app' }, { in: join(root, 'src/styles/app.css'), out: 'app' },
    ...[...enabledIds].map((id) => ({ in: join(root, 'src/tools', id, 'tool.js'), out: 'tool-' + id }))],
  bundle: true, splitting: true, format: 'esm', minify: true, target: TARGET, outdir: assetsDir,
  entryNames: '[name]-[hash]', chunkNames: '[name]-[hash]', metafile: true, legalComments: 'none', logLevel: 'warning',
  define: { 'globalThis.process': 'undefined' },
  plugins: [urlAssetPlugin()],
});
const outputs = app.metafile.outputs;
const outName = (p) => basename(p);
const jsEntry = Object.keys(outputs).find((p) => outputs[p].entryPoint && outputs[p].entryPoint.endsWith('main.js'));
const cssEntry = Object.keys(outputs).find((p) => p.endsWith('.css') && outputs[p].entryPoint && outputs[p].entryPoint.endsWith('app.css'));
/** Static (initial) import closure of the entry. */
function staticClosure(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const imp of outputs[file].imports) if (imp.kind === 'import-statement') staticClosure(imp.path, seen);
  return seen;
}
const initial = [...staticClosure(jsEntry)];
const preload = initial.filter((p) => p !== jsEntry).map((p) => 'assets/' + outName(p));

/* ---------- 4. pages ---------- */
// A tool page also preloads its own chunk and its static imports, fetched in parallel with
// the shell instead of after it.
const initialSet = new Set(initial);
function toolClosure(id) {
  const chunk = Object.keys(outputs).find((p) => outputs[p].entryPoint === 'src/tools/' + id + '/tool.js');
  const files = [];
  const seen = new Set();
  (function add(f) {
    if (!f || seen.has(f) || initialSet.has(f)) return;
    seen.add(f);
    files.push(f);
    for (const imp of outputs[f].imports) if (imp.kind === 'import-statement') add(imp.path);
  })(chunk);
  return files;
}
const pages = await writeRoutes(dist, {
  css: 'assets/' + outName(cssEntry), js: 'assets/' + outName(jsEntry),
  preload: (page) => preload.concat(page.tool ? toolClosure(page.tool).map((f) => 'assets/' + outName(f)) : []),
});

/* ---------- 5. host config, robots, sitemap, licences ---------- */
const { SITE } = await import(pathToFileURL(join(root, 'src/config/site.js')).href);
const siteUrl = (process.env.SITE_URL || SITE.url || '').replace(/\/$/, '');
const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
};
writeFileSync(join(dist, '.htaccess'), `# Generated by scripts/build.mjs
Options -Indexes
DirectoryIndex index.html
AddType text/javascript .js .mjs
AddType text/css .css
AddCharset utf-8 .html .js .css .xml .txt

<IfModule mod_headers.c>
${Object.entries(SECURITY_HEADERS).map(([k, val]) => `  Header always set ${k} "${val.replace(/"/g, '\\"')}"`).join('\n')}
  # Hashed assets never change; pages are revalidated so deploys take effect at once.
  <FilesMatch "\\.(js|css)(\\.br|\\.gz)?$">
    Header set Cache-Control "public, max-age=31536000, immutable"
  </FilesMatch>
  <FilesMatch "\\.(html|xml|txt)$">
    Header set Cache-Control "no-cache"
  </FilesMatch>
</IfModule>

# Serve precompressed files when the browser accepts them.
<IfModule mod_rewrite.c>
  RewriteEngine On
  RewriteCond %{HTTP:Accept-Encoding} br
  RewriteCond %{REQUEST_FILENAME}.br -f
  RewriteRule ^(.+)\\.(js|css|html|xml|svg)$ $1.$2.br [L]
  RewriteCond %{HTTP:Accept-Encoding} gzip
  RewriteCond %{REQUEST_FILENAME}.gz -f
  RewriteRule ^(.+)\\.(js|css|html|xml|svg)$ $1.$2.gz [L]
  <FilesMatch "\\.js\\.(br|gz)$">
    ForceType text/javascript
  </FilesMatch>
  <FilesMatch "\\.css\\.(br|gz)$">
    ForceType text/css
  </FilesMatch>
  <FilesMatch "\\.html\\.(br|gz)$">
    ForceType text/html
  </FilesMatch>
  <FilesMatch "\\.xml\\.(br|gz)$">
    ForceType application/xml
  </FilesMatch>
  <FilesMatch "\\.br$">
    Header set Content-Encoding br
    Header append Vary Accept-Encoding
  </FilesMatch>
  <FilesMatch "\\.gz$">
    Header set Content-Encoding gzip
    Header append Vary Accept-Encoding
  </FilesMatch>
</IfModule>
`);
writeFileSync(join(dist, '_headers'), `/*\n${Object.entries(SECURITY_HEADERS).map(([k, val]) => `  ${k}: ${val}`).join('\n')}\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n`);
writeFileSync(join(dist, 'robots.txt'), 'User-agent: *\nAllow: /\n' + (siteUrl ? `Sitemap: ${siteUrl}/sitemap.xml\n` : ''));
if (siteUrl) {
  const urls = pages.filter((p) => !p.alias).map((p) => `  <url><loc>${siteUrl}/${p.path}</loc></url>`);
  writeFileSync(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
}
if (existsSync(join(root, 'vendor/licenses'))) cpSync(join(root, 'vendor/licenses'), join(dist, 'licenses'), { recursive: true });
if (existsSync(join(root, 'vendor/VERSIONS.txt'))) cpSync(join(root, 'vendor/VERSIONS.txt'), join(dist, 'licenses/VERSIONS.txt'));

/* ---------- 6. compression + size report ---------- */
const sizes = new Map();
function compress(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { compress(p); continue; }
    if (!/\.(js|css|html|xml|svg|txt|json)$/.test(e.name)) continue;
    const buf = readFileSync(p);
    const gz = gzipSync(buf, { level: 9 });
    const br = brotliCompressSync(buf, { params: { [zc.BROTLI_PARAM_QUALITY]: 11, [zc.BROTLI_PARAM_SIZE_HINT]: buf.length } });
    if (buf.length > 1024 && /\.(js|css|html|xml|svg)$/.test(e.name)) {
      writeFileSync(p + '.gz', gz);
      writeFileSync(p + '.br', br);
    }
    sizes.set(relative(dist, p).replace(/\\/g, '/'), { raw: buf.length, gzip: gz.length, brotli: br.length });
  }
}
compress(dist);

const sum = (files) => files.reduce((a, f) => {
  const s = sizes.get(f);
  return { raw: a.raw + s.raw, gzip: a.gzip + s.gzip, brotli: a.brotli + s.brotli };
}, { raw: 0, gzip: 0, brotli: 0 });
const initialFiles = initial.map((p) => 'assets/' + outName(p));
const initialJs = sum(initialFiles);
const css = sum(['assets/' + outName(cssEntry)]);

// Per tool: the tool's own chunk plus any static imports that are not already initial.
const perTool = [];
for (const t of TOOLS.filter((x) => x.enabled)) {
  const files = toolClosure(t.id).map((f) => 'assets/' + outName(f));
  perTool.push({ id: t.id, files: files.length, ...sum(files) });
}
const kb = (n) => (n / 1024).toFixed(1) + ' KB';
const allJs = [...sizes].filter(([f]) => f.endsWith('.js'));
const report = {
  generated: new Date().toISOString(),
  budget: { initialJsGzip: BUDGET_INITIAL_JS_GZIP },
  initialJs: { files: initialFiles, ...initialJs },
  initialCss: css,
  totalJs: { files: allJs.length, ...sum(allJs.map(([f]) => f)) },
  perTool,
  pages: pages.map((p) => p.file),
  workers: [...assetMap.values()].filter((f) => f.endsWith('.js')),
};
writeFileSync(join(dist, 'size-report.json'), JSON.stringify(report, null, 2));

console.log(`\nBuilt ${pages.length} pages, ${allJs.length} JS files into dist/ in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
console.log(`Initial JS  ${kb(initialJs.raw).padStart(9)} raw  ${kb(initialJs.gzip).padStart(9)} gzip  ${kb(initialJs.brotli).padStart(9)} brotli  (${initialFiles.length} files; budget ${kb(BUDGET_INITIAL_JS_GZIP)} gzip)`);
console.log(`Initial CSS ${kb(css.raw).padStart(9)} raw  ${kb(css.gzip).padStart(9)} gzip  ${kb(css.brotli).padStart(9)} brotli`);
console.log('Per tool (lazy, excluding shared initial code):');
for (const t of perTool) console.log(`  ${t.id.padEnd(22)} ${kb(t.raw).padStart(9)} raw  ${kb(t.gzip).padStart(9)} gzip  (${t.files} files)`);
console.log('Workers/styles: ' + report.workers.length + ' worker files, ' + cssEntries.length + ' tool stylesheets');
if (!siteUrl) console.log('No SITE_URL set: sitemap.xml skipped (set SITE_URL=https://your.domain to generate it).');

if (initialJs.gzip > BUDGET_INITIAL_JS_GZIP) {
  console.error(`build failed: initial JS ${kb(initialJs.gzip)} gzip exceeds the ${kb(BUDGET_INITIAL_JS_GZIP)} budget`);
  process.exit(1);
}

