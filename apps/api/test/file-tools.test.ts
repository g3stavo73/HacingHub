import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertWorkspacePath } from '../src/tools/builtin.js';

let root: string;
let outside: string;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'hacinghub-workspace-'));
  outside = await fs.mkdtemp(path.join(os.tmpdir(), 'hacinghub-outside-'));
  await fs.writeFile(path.join(outside, 'secret.txt'), 'outside secret');
  await fs.symlink(outside, path.join(root, 'escape'));
});

afterAll(async () => {
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(outside, { recursive: true, force: true });
});

describe('workspace file boundary', () => {
  it('allows paths that stay inside the workspace', async () => {
    await fs.writeFile(path.join(root, 'inside.txt'), 'inside');
    await expect(assertWorkspacePath(root, path.join(root, 'inside.txt'))).resolves.toBeUndefined();
    await expect(assertWorkspacePath(root, path.join(root, 'new.txt'))).resolves.toBeUndefined();
  });

  it('rejects reads and writes through a symlink that escapes the workspace', async () => {
    await expect(assertWorkspacePath(root, path.join(root, 'escape', 'secret.txt'))).rejects.toThrow(
      /escapes the workspace/,
    );
    await expect(assertWorkspacePath(root, path.join(root, 'escape', 'new', 'file.txt'))).rejects.toThrow(
      /escapes the workspace/,
    );
  });
});
