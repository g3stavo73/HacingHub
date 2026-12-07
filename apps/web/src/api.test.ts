import { describe, expect, it } from 'vitest';
import { normalizeApiBase } from './api';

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
