import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  getApiBase,
  hasConfiguredApiBase,
  hasServer,
  isStandaloneBuild,
  normalizeApiBase,
  resolveApiBase,
  setApiBase,
} from './api';
import { validateServerOrigin } from './components/ServerConnect';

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

describe('validateServerOrigin', () => {
  it('accepts a full http(s) origin', () => {
    expect(validateServerOrigin('https://hub.example.com')).toBeNull();
    expect(validateServerOrigin('http://127.0.0.1:12000/api/')).toBeNull();
  });

  it('rejects an empty or schemeless address in Portuguese', () => {
    expect(validateServerOrigin('')).toMatch(/Informe o endereço/);
    expect(validateServerOrigin('hub.example.com')).toMatch(/http:\/\/ ou https:\/\//);
  });
});
