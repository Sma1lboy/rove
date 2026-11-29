// Builds what rove.run serves for theme packages from their one source, `docs/examples/themes/`:
//   themes/<name>.package.json  the package as one JSON bundle (`rove theme add <url>` installs it)
//   themes/packages.json        the list themes.html draws: name, description, swatch colours
//   themes/shots/<name>.png     the package's screenshot from `docs/assets/themes/`
// Run by the deploy workflow before `vercel build`; the output is gitignored.
//   node scripts/build-theme-packages.mjs [--out <dir>]
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../..');
const source = join(repo, 'docs/examples/themes');
const shots = join(repo, 'docs/assets/themes');
const bundled = join(repo, 'packages/rove-core/src/theme');
const outFlag = process.argv.indexOf('--out');
const out = outFlag === -1 ? resolve(here, '../themes') : resolve(process.argv[outFlag + 1]);

function filesUnder(dir, root = dir) {
  return readdirSync(dir).sort().flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? filesUnder(full, root) : [relative(root, full).split('\\').join('/')];
  });
}

// A slot's colour for one mode: a hex, a `defs` name, or a { dark, light } pair of either.
function colour(palette, slot, mode) {
  let value = palette.theme?.[slot];
  if (value && typeof value === 'object') value = value[mode];
  for (let hops = 0; typeof value === 'string' && !value.startsWith('#') && hops < 8; hops++) value = palette.defs?.[value];
  return typeof value === 'string' ? value : null;
}

const SWATCH = ['background', 'backgroundPanel', 'border', 'text', 'primary', 'accent', 'success', 'warning', 'error'];
mkdirSync(join(out, 'shots'), { recursive: true });
const index = [];
for (const name of readdirSync(source).sort()) {
  const dir = join(source, name);
  if (!existsSync(join(dir, 'theme.json'))) continue;
  const theme = JSON.parse(readFileSync(join(dir, 'theme.json'), 'utf8'));
  const components = existsSync(join(dir, 'components')) ? filesUnder(join(dir, 'components')) : [];
  const files = Object.fromEntries(components.map((file) => [`components/${file}`, readFileSync(join(dir, 'components', file), 'utf8')]));
  writeFileSync(join(out, `${name}.package.json`), `${JSON.stringify({ rovePackage: 1, name, theme, files })}\n`);
  // A package that extends a bundled theme draws with that theme's colours.
  const palette = theme.extends ? JSON.parse(readFileSync(join(bundled, `${theme.extends}.json`), 'utf8')) : theme;
  const shot = existsSync(join(shots, `${name}.png`));
  if (shot) copyFileSync(join(shots, `${name}.png`), join(out, 'shots', `${name}.png`));
  index.push({
    name,
    description: theme.description ?? '',
    slots: Object.keys(theme.slots ?? {}),
    swatch: SWATCH.map((slot) => colour(palette, slot, 'dark')).filter(Boolean),
    shot: shot ? `themes/shots/${name}.png` : null,
  });
}
writeFileSync(join(out, 'packages.json'), `${JSON.stringify(index, null, 2)}\n`);
console.log(`${index.length} theme packages -> ${out}`);
