/**
 * Builds the locally bundled, browser-ready third-party libraries into vendor/.
 *
 * vendor/ is committed so the development site runs from source with no build step.
 * Each bundle is a self-contained ES module that tools (and module Web Workers) load
 * lazily with import(). The production build bundles them again into hashed chunks.
 * Run `npm run vendor` after upgrading a library.
 */
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'vendor');
const require = createRequire(import.meta.url);
const pkgDir = (name) => dirname(require.resolve(name + '/package.json'));

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'licenses'), { recursive: true });

/** Bundle an inline entry (ESM/CJS source) into a minified, self-contained ES module. */
async function bundle(file, contents) {
  await build({
    stdin: { contents, resolveDir: root, loader: 'js' },
    bundle: true,
    minify: true,
    format: 'esm',
    target: ['es2020'],
    platform: 'browser',
    legalComments: 'eof',
    banner: { js: '// @ts-nocheck' }, // third-party code: not type-checked
    outfile: join(out, file),
    logLevel: 'warning',
  });
}

await bundle('sql-formatter.js', "export { format, supportedDialects } from 'sql-formatter';");
await bundle('beautify-js.js', "import js from 'js-beautify/js/src/javascript/index'; export default js;");
await bundle('beautify-css.js', "import css from 'js-beautify/js/src/css/index'; export default css;");
// HTML beautifier formats embedded <script>/<style> with the JS and CSS beautifiers.
await bundle('beautify-html.js', "import b from 'js-beautify/js/src/index'; export default b.html;");
await bundle('yaml.js', "export * from 'yaml';");
await bundle('terser.js', "export { minify } from 'terser';");
await bundle('cronstrue.js', "import c from 'cronstrue'; export default c;");
await bundle('diff.js', "export * from 'diff';");

const licenses = {
  'sql-formatter': 'LICENSE',
  'js-beautify': 'LICENSE',
  yaml: 'LICENSE',
  terser: 'LICENSE',
  cronstrue: 'LICENSE',
  diff: 'LICENSE',
};
const versions = [];
for (const [name, file] of Object.entries(licenses)) {
  const dir = pkgDir(name);
  const src = join(dir, file);
  if (existsSync(src)) copyFileSync(src, join(out, 'licenses', name + '.txt'));
  versions.push(name + '@' + JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version);
}
writeFileSync(join(out, 'VERSIONS.txt'), versions.join('\n') + '\n');

for (const f of ['sql-formatter', 'beautify-js', 'beautify-css', 'beautify-html', 'yaml', 'terser', 'cronstrue', 'diff']) {
  const size = statSync(join(out, f + '.js')).size;
  console.log(('vendor/' + f + '.js').padEnd(28), (size / 1024).toFixed(1).padStart(7), 'KB');
}
