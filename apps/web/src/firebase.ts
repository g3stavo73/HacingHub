import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GithubAuthProvider,
  GoogleAuthProvider,
  OAuthProvider,
  type Auth,
  type User as FirebaseUser,
} from 'firebase/auth';

/**
 * Firebase client configuration for the `hacinghub` project.
 *
 * These values are public client configuration, not secrets: they ship in
 * the frontend bundle and identify the Firebase project to the JS SDK.
 * They can be overridden with `VITE_FIREBASE_*` environment variables at
 * build time; the defaults below match the Firebase console (project
 * hacinghub, with Google, Microsoft and GitHub sign-in enabled), except
 * `apiKey`, which has no real default. When no key is configured the SDK
 * gets a clearly fake placeholder so the app still loads in demo mode;
 * social sign-in then fails with Firebase's own invalid-key error instead
 * of crashing the whole client at import time.
 * Provider client secrets live only in the Firebase console and are never
 * stored in this repo.
 *
 * The deployment domain must also be listed under Firebase Authentication
 * > Settings > Authorized domains, otherwise sign-in fails with
 * `auth/unauthorized-domain`.
 */
const DEMO_API_KEY = 'demo-api-key-not-configured';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || DEMO_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'hacinghub.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'hacinghub',
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'hacinghub.firebasestorage.app',
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '532247173865',
  appId:
    import.meta.env.VITE_FIREBASE_APP_ID || '1:532247173865:web:4ffc7410315d0f8d93ee78',
};

export const firebaseApp: FirebaseApp = initializeApp(firebaseConfig);
export const firebaseAuth: Auth = getAuth(firebaseApp);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const microsoftProvider = new OAuthProvider('microsoft.com');
microsoftProvider.setCustomParameters({ prompt: 'select_account' });

export const githubProvider = new GithubAuthProvider();
githubProvider.addScope('read:user');
githubProvider.addScope('user:email');

/* ------------------------------------------------------------------ */
/* Social profile (from the Firebase session, never from a guess)      */
/* ------------------------------------------------------------------ */

export type SocialProviderId = 'google' | 'microsoft' | 'github';

export interface SocialProfile {
  provider: SocialProviderId;
  /** e.g. "Google", "Microsoft", "GitHub" */
  providerLabel: string;
  displayName: string | null;
  email: string | null;
  /** Avatar URL supplied by the provider, if any. */
  photoUrl: string | null;
}

const SOCIAL_PROVIDER_IDS: Record<string, SocialProviderId> = {
  'google.com': 'google',
  'microsoft.com': 'microsoft',
  'github.com': 'github',
};

export function socialProviderLabel(provider: SocialProviderId): string {
  switch (provider) {
    case 'google':
      return 'Google';
    case 'microsoft':
      return 'Microsoft';
    case 'github':
      return 'GitHub';
  }
}

/**
 * Describe the social account behind a Firebase session, or `null` when
 * the session is a local email/password login (or there is no Firebase
 * session at all). The provider and photo come straight from the Firebase
 * SDK's `providerData` — they are only shown when Firebase actually
 * reports them, never invented from the HacingHub account.
 */
export function socialProfileFromFirebaseUser(user: FirebaseUser | null): SocialProfile | null {
  if (!user) return null;
  const providerId = user.providerData.find(
    (info) => info.providerId in SOCIAL_PROVIDER_IDS,
  )?.providerId;
  const provider = providerId ? SOCIAL_PROVIDER_IDS[providerId] : undefined;
  if (!provider) return null;
  return {
    provider,
    providerLabel: socialProviderLabel(provider),
    displayName: user.displayName ?? null,
    email: user.email ?? null,
    photoUrl: user.photoURL ?? null,
  };
}
