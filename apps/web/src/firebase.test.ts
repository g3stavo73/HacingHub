import { describe, expect, it } from 'vitest';
import { firebaseApp, githubProvider, googleProvider, microsoftProvider } from './firebase';

describe('firebase config', () => {
  it('points at the hacinghub project', () => {
    expect(firebaseApp.options.projectId).toBe('hacinghub');
    expect(firebaseApp.options.authDomain).toBe('hacinghub.firebaseapp.com');
  });

  it('exposes the three social providers', () => {
    expect(googleProvider.providerId).toBe('google.com');
    expect(microsoftProvider.providerId).toBe('microsoft.com');
    expect(githubProvider.providerId).toBe('github.com');
  });
});
