import { packager } from '@electron/packager';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const pkg = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8'));
const electronVersion = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/electron/package.json'), 'utf8')).version;
const out = path.join(root, 'dist', 'apps');

const targets = [
  { platform: 'linux', arch: 'x64' },
  { platform: 'win32', arch: 'x64' },
  { platform: 'darwin', arch: 'arm64' },
  { platform: 'darwin', arch: 'x64' },
];

fs.mkdirSync(out, { recursive: true });
for (const target of targets) {
  const [appDir] = await packager({
    dir: here,
    out,
    name: 'HacingHub',
    platform: target.platform,
    arch: target.arch,
    electronVersion,
    appVersion: pkg.version,
    overwrite: true,
    asar: false,
    prune: true,
    executableName: 'HacingHub',
    appCopyright: `Copyright ${new Date().getFullYear()} HacingHub contributors`,
    ignore: [/^\/dist($|\/)/, /^\/build\/package\.json$/],
  });
  const base = path.basename(appDir);
  const zipName = `${base}.zip`;
  const result = spawnSync('zip', ['-qr', zipName, base], { cwd: out, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`zip failed for ${base}`);
  fs.rmSync(appDir, { recursive: true, force: true });
  console.log(`${zipName} ready`);
}
