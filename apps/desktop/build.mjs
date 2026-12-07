import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const out = path.join(here, 'build');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'web'), { recursive: true });

await build({
  entryPoints: [path.join(root, 'apps/api/src/server.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: path.join(out, 'server.cjs'),
  external: ['node:sqlite'],
  logLevel: 'info',
});

fs.cpSync(path.join(root, 'apps/web/dist'), path.join(out, 'web'), { recursive: true });
console.log(`Desktop payload ready in ${out}`);
