// domutils v4 removed the `isTag` export that cheerio-select / css-select
// (written for domutils v3) still rely on, both directly and via the
// css-select adapter they pass around. We force domutils ^4.1.0 via yarn
// resolutions for Dependabot, so shim `isTag` back into those two
// intermediary packages (ESM + CJS builds) after every install.
// Idempotent; no-op when the packages are absent.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MARKER = 'isTagShim';
const SHIM = [
  `const ${MARKER} = (node) =>`,
  "  node != null && (node.type === 'tag' || node.type === 'script' || node.type === 'style');",
  `const DomUtilsAdapter = { ...DomUtils, isTag: ${MARKER} };`,
].join('\n');

function patchFile(file) {
  if (!existsSync(file)) return false;
  let src = readFileSync(file, 'utf8');
  if (src.includes(MARKER)) return false;
  if (!src.includes('DomUtils')) return false;
  const original = src;
  // Direct uses in cheerio-select.
  src = src.split('DomUtils.isTag').join(MARKER);
  // Adapter handed to css-select from cheerio-select.
  src = src.split(', DomUtils,').join(', DomUtilsAdapter,');
  // Default adapter inside css-select.
  src = src.split('adapter: DomUtils,').join('adapter: DomUtilsAdapter,');
  src = src.split('(opts.adapter = DomUtils)').join('(opts.adapter = DomUtilsAdapter)');
  if (src === original) return false;
  // Inject the shim right after the DomUtils import/require line.
  const lines = src.split('\n');
  const idx = lines.findIndex((l) => l.includes('DomUtils') && (l.includes('domutils')));
  if (idx === -1) return false;
  lines.splice(idx + 1, 0, SHIM);
  writeFileSync(file, lines.join('\n'));
  return true;
}

function findPackages(dir, depth, out) {
  if (depth < 0 || !existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = join(dir, entry.name);
    if (entry.name === 'cheerio-select' || entry.name === 'css-select') out.push(full);
    if (entry.name === 'node_modules' || entry.name.startsWith('@')) {
      findPackages(full, depth - 1, out);
    } else if (depth > 0) {
      findPackages(join(full, 'node_modules'), depth - 1, out);
    }
  }
  return out;
}

const root = join(process.cwd(), 'node_modules');
const pkgs = findPackages(root, 4, []);
let patched = 0;
for (const pkg of pkgs) {
  for (const rel of ['lib/esm/index.js', 'lib/index.js']) {
    if (patchFile(join(pkg, rel))) patched += 1;
  }
}
console.log(`[patch-domutils-istag] patched ${patched} file(s) in ${pkgs.length} package(s)`);
