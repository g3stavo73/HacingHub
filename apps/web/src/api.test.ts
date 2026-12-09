import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  api,
  getApiBase,
  hasConfiguredApiBase,
  hasServer,
  isStandaloneBuild,
  normalizeApiBase,
  resolveApiBase,
  resolveServerPlan,
  setApiBase,
  validateServerOrigin,
} from './api';

/** Minimal localStorage stand-in: vitest runs in node, which has none. */
function installLocalStorageStub() {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  } as Storage;
}

describe('normalizeApiBase', () => {
  it('keeps a server origin and strips trailing slashes', () => {
    expect(normalizeApiBase('https://hub.example.com/')).toBe('https://hub.example.com');
  });

  it('removes a trailing /api segment', () => {
    expect(normalizeApiBase('http://127.0.0.1:12000/api')).toBe('http://127.0.0.1:12000');
  });

  it('returns an empty string for no server', () => {
    expect(normalizeApiBase(null)).toBe('');
    expect(normalizeApiBase('   ')).toBe('');
  });
});

describe('resolveApiBase', () => {
  it('prefers the saved browser override over the build-time default', () => {
    expect(resolveApiBase('https://saved.example.com', 'https://default.example.com')).toBe(
      'https://saved.example.com',
    );
  });

  it('falls back to the build-time default when nothing is saved', () => {
    expect(resolveApiBase(null, 'https://default.example.com/')).toBe('https://default.example.com');
    expect(resolveApiBase('   ', 'https://default.example.com/api')).toBe('https://default.example.com');
  });

  it('returns an empty string when neither is set (no fake API URL)', () => {
    expect(resolveApiBase(null)).toBe('');
    expect(resolveApiBase(null, null)).toBe('');
    expect(resolveApiBase('   ', '   ')).toBe('');
  });
});

describe('resolveServerPlan', () => {
  it('uses the saved override first and marks it connected', () => {
    expect(resolveServerPlan('https://saved.example.com', 'https://build.example.com', true)).toEqual({
      base: 'https://saved.example.com',
      source: 'saved',
      connected: true,
    });
  });

  it('falls back to the build-time origin', () => {
    expect(resolveServerPlan(null, 'https://build.example.com', true)).toEqual({
      base: 'https://build.example.com',
      source: 'build',
      connected: true,
    });
  });

  it('uses same-origin only for the web-host build', () => {
    expect(resolveServerPlan(null, null, false)).toEqual({
      base: '',
      source: 'same-origin',
      connected: true,
    });
  });

  it('stays in demo mode for a standalone build without an origin', () => {
    expect(resolveServerPlan(null, null, true)).toEqual({
      base: '',
      source: 'demo',
      connected: false,
    });
  });
});

describe('getApiBase / hasConfiguredApiBase', () => {
  beforeEach(() => installLocalStorageStub());
  afterEach(() => {
    setApiBase(null);
    delete (globalThis as unknown as Record<string, unknown>).__HACINGHUB_STANDALONE__;
  });

  it('returns the saved override and reports a configured base', () => {
    setApiBase('https://hub.example.com/');
    expect(getApiBase()).toBe('https://hub.example.com');
    expect(hasConfiguredApiBase()).toBe(true);
  });

  it('is empty and unconfigured when nothing is saved and no default exists', () => {
    expect(getApiBase()).toBe('');
    expect(hasConfiguredApiBase()).toBe(false);
  });

  it('clearing the override removes the saved origin', () => {
    setApiBase('https://hub.example.com');
    setApiBase(null);
    expect(getApiBase()).toBe('');
    expect(hasConfiguredApiBase()).toBe(false);
  });
});

describe('hasServer (standalone vs web-host build)', () => {
  beforeEach(() => installLocalStorageStub());
  afterEach(() => {
    setApiBase(null);
    delete (globalThis as unknown as Record<string, unknown>).__HACINGHUB_STANDALONE__;
  });

  it('is true in the web-host build, where same-origin /api always exists', () => {
    expect(isStandaloneBuild()).toBe(false);
    expect(hasServer()).toBe(true);
  });

  it('is false in a standalone build with no server configured', () => {
    (globalThis as unknown as Record<string, unknown>).__HACINGHUB_STANDALONE__ = true;
    expect(isStandaloneBuild()).toBe(true);
    expect(hasServer()).toBe(false);
  });

  it('is true in a standalone build once a server is saved', () => {
    (globalThis as unknown as Record<string, unknown>).__HACINGHUB_STANDALONE__ = true;
    setApiBase('https://hub.example.com');
    expect(hasServer()).toBe(true);
  });
});


describe('api without a server', () => {
  beforeEach(installLocalStorageStub);
  afterEach(() => {
    setApiBase(null);
    delete (globalThis as unknown as Record<string, unknown>).__HACINGHUB_STANDALONE__;
    vi.restoreAllMocks();
  });

  it('rejects before fetching /api on a static host with no server', async () => {
    (globalThis as unknown as Record<string, unknown>).__HACINGHUB_STANDALONE__ = true;
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(api('/settings')).rejects.toMatchObject({
      status: 0,
      code: 'server_unavailable',
      message: expect.stringContaining('No HacingHub server is connected'),
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('validateServerOrigin', () => {
  it('accepts a full http(s) origin', () => {
    expect(validateServerOrigin('https://hub.example.com')).toBeNull();
    expect(validateServerOrigin('http://127.0.0.1:12000/api/')).toBeNull();
  });

  it('rejects an empty or schemeless address in Portuguese', () => {
    expect(validateServerOrigin('')).toMatch(/Informe o endereço/);
    expect(validateServerOrigin('hub.example.com')).toMatch(/http:\/\/ ou https:\/\//);
  });

  it('rejects malformed and non-http origins', () => {
    expect(validateServerOrigin('https://')).toMatch(/Informe o endereço completo/);
    expect(validateServerOrigin('ftp://hub.example.com')).toMatch(/Informe o endereço completo/);
    expect(validateServerOrigin('https://hub example.com')).toMatch(/Informe o endereço completo/);
  });
});
