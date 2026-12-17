/**
 * npm run validate — fails (exit 1) when the registry is invalid:
 *   schema (ids, slugs, categories, icons, templates, layouts) via src/registry/validate.js,
 *   plus file checks: each enabled tool has tool.js with a default export containing mount(),
 *   an e2e scenario, a loader that imports its own folder, and no orphan tool folders.
 * Also used by scripts/build.mjs.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const imp = (p) => import(pathToFileURL(join(root, p)).href);

export async function validateAll() {
  const { TOOLS } = await imp('src/registry/tools.js');
  const { CATEGORIES } = await imp('src/config/categories.js');
  const { TEMPLATES } = await imp('src/registry/templates.js');
  const { ICON_PATHS } = await imp('src/ui/icons.generated.js');
  const { validateRegistry } = await imp('src/registry/validate.js');
  const errors = validateRegistry(TOOLS, CATEGORIES, TEMPLATES, new Set(Object.keys(ICON_PATHS)));
  const warnings = [];
  for (const t of TOOLS) {
    const dir = join(root, 'src', 'tools', t.id);
    const toolFile = join(dir, 'tool.js');
    if (!String(t.load).includes(`../tools/${t.id}/tool.js`)) errors.push(`${t.id}: load() must import ../tools/${t.id}/tool.js`);
    if (!existsSync(toolFile)) {
      (t.enabled ? errors : warnings).push(`${t.id}: module src/tools/${t.id}/tool.js is missing`);
      continue;
    }
    const src = readFileSync(toolFile, 'utf8');
    if (!/export default\s*\{[\s\S]*\bmount\s*\(/.test(src)) errors.push(`${t.id}: tool.js has no default export with mount(ctx)`);
    if (/\b(eval|new Function)\s*\(/.test(src)) errors.push(`${t.id}: tool.js must not execute code (eval / new Function)`);
    if (t.enabled && !existsSync(join(dir, 'e2e.mjs'))) errors.push(`${t.id}: enabled tool has no e2e.mjs scenario`);
    if (t.enabled && existsSync(join(dir, 'core.js')) && !existsSync(join(dir, 'core.test.js'))) warnings.push(`${t.id}: core.js has no core.test.js`);
  }
  const ids = new Set(TOOLS.map((t) => t.id));
  for (const d of readdirSync(join(root, 'src', 'tools'), { withFileTypes: true })) {
    if (d.isDirectory() && !d.name.startsWith('_') && !ids.has(d.name)) warnings.push(`src/tools/${d.name}: folder is not in the registry`);
  }
  return { errors, warnings, count: TOOLS.length, enabled: TOOLS.filter((t) => t.enabled).length };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { errors, warnings, count, enabled } = await validateAll();
  for (const w of warnings) console.warn('warning: ' + w);
  for (const e of errors) console.error('error: ' + e);
  console.log(errors.length ? `registry INVALID: ${errors.length} error(s)` : `registry valid: ${count} tools (${enabled} enabled)`);
  process.exit(errors.length ? 1 : 0);
}
