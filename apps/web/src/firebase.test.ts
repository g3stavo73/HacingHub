import { describe, expect, it } from 'vitest';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  firebaseApp,
  githubProvider,
  googleProvider,
  microsoftProvider,
  socialProfileFromFirebaseUser,
} from './firebase';

function fakeFirebaseUser(overrides: Record<string, unknown> = {}): FirebaseUser {
  return {
    displayName: 'Ada Lovelace',
    email: 'ada@example.test',
    photoURL: 'https://example.test/ada.jpg',
    providerData: [{ providerId: 'google.com' }],
    ...overrides,
  } as unknown as FirebaseUser;
}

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

describe('socialProfileFromFirebaseUser', () => {
  it('returns null without a Firebase session', () => {
    expect(socialProfileFromFirebaseUser(null)).toBeNull();
  });

  it('maps a Google session with its provider photo', () => {
    const profile = socialProfileFromFirebaseUser(fakeFirebaseUser());
    expect(profile).toEqual({
      provider: 'google',
      providerLabel: 'Google',
      displayName: 'Ada Lovelace',
      email: 'ada@example.test',
      photoUrl: 'https://example.test/ada.jpg',
    });
  });

  it('maps Microsoft and GitHub sessions', () => {
    expect(
      socialProfileFromFirebaseUser(
        fakeFirebaseUser({ providerData: [{ providerId: 'microsoft.com' }] }),
      )?.providerLabel,
    ).toBe('Microsoft');
    expect(
      socialProfileFromFirebaseUser(
        fakeFirebaseUser({ providerData: [{ providerId: 'github.com' }] }),
      )?.providerLabel,
    ).toBe('GitHub');
  });

  it('returns null for a local password session', () => {
    expect(
      socialProfileFromFirebaseUser(
        fakeFirebaseUser({ providerData: [{ providerId: 'password' }] }),
      ),
    ).toBeNull();
    expect(socialProfileFromFirebaseUser(fakeFirebaseUser({ providerData: [] }))).toBeNull();
  });

  it('tolerates a missing photo', () => {
    const profile = socialProfileFromFirebaseUser(fakeFirebaseUser({ photoURL: null }));
    expect(profile?.photoUrl).toBeNull();
  });
});
