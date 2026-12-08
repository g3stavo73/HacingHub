import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION as apiVersion } from '../src/routes/platform.js';
import { VERSION as cliVersion } from '../../cli/src/version.js';

// Every version source in the repo must agree, so a release bump cannot
// drift silently. The root package.json is the reference; all other
// sources (workspace packages, API platform VERSION, CLI VERSION, the
// Python worker, the PHP gateway and the .NET policy engine) must match it.
// /healthz and the MCP clientInfo version derive from the API platform
// VERSION instead of carrying their own literals.
const testDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(testDir, '..', '..', '..');

function read(rel: string): string {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function packageVersion(rel: string): string {
  const pkg = JSON.parse(read(rel)) as { version?: unknown };
  expect(typeof pkg.version, `${rel} must have a version`).toBe('string');
  return pkg.version as string;
}

const SEMVER = /^\d+\.\d+\.\d+$/;

describe('version agreement', () => {
  it('root and workspace package.json versions agree', () => {
    const expected = packageVersion('package.json');
    expect(expected).toMatch(SEMVER);
    for (const rel of [
      'apps/api/package.json',
      'apps/web/package.json',
      'apps/cli/package.json',
      'apps/desktop/package.json',
      'packages/shared/package.json',
    ]) {
      expect(packageVersion(rel), rel).toBe(expected);
    }
  });

  it('API platform VERSION and CLI VERSION match the package version', () => {
    const expected = packageVersion('package.json');
    expect(apiVersion).toBe(expected);
    expect(cliVersion).toBe(expected);
  });

  it('service health/version literals match the package version', () => {
    const expected = packageVersion('package.json');
    const worker = read('services/ai-worker/app/main.py');
    expect(worker).toContain(`VERSION = "${expected}"`);
    const gateway = read('services/provider-gateway/public/index.php');
    expect(gateway).toContain(`'version' => '${expected}'`);
    const policy = read('services/policy-engine/Program.cs');
    expect(policy).toContain(`version = "${expected}"`);
  });

  it('app code derives versions from the platform VERSION, with no literals', () => {
    const app = read('apps/api/src/app.ts');
    expect(app).toContain('version: VERSION');
    expect(app).not.toMatch(/version: '\d+\.\d+\.\d+'/);
    const integrations = read('apps/api/src/services/integrations.ts');
    expect(integrations).toContain('version: VERSION');
    expect(integrations).not.toMatch(/version: '\d+\.\d+\.\d+'/);
    const platform = read('apps/api/src/routes/platform.ts');
    expect(platform).toMatch(/export const VERSION = '\d+\.\d+\.\d+';/);
  });

  it('docs and release artifacts name the same version', () => {
    const expected = packageVersion('package.json');
    expect(read('CHANGELOG.md')).toContain(`## [${expected}]`);
    expect(read('docs/pages/index.html')).toContain(`Release ${expected}`);
    const readme = read('README.md');
    expect(readme).toContain(`HacingHub-android-${expected}-debug.apk`);
    expect(readme).toContain(`hacinghub-pages-${expected}.zip`);
  });
});
